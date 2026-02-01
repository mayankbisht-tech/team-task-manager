const functions = require('firebase-functions');
const admin = require('firebase-admin');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { addTeamMember } = require('./teams.js');
const { getEmailConfig, getAppConfig } = require('./config.js');

/**
 * Generate secure random token for invitations
 * Uses crypto.randomBytes for cryptographically secure token generation
 */
const generateSecureToken = () => {
  // Generate 32 random bytes and convert to hex (64 character string)
  // This provides 256 bits of entropy, making it cryptographically secure
  return crypto.randomBytes(32).toString('hex');
};

/**
 * Validate invitation token and check for replay attacks
 */
const validateInvitationToken = async (token, userEmail) => {
  // Find invitation by token
  const inviteQuery = await db.collection('invitations')
    .where('token', '==', token)
    .where('status', '==', 'pending')
    .limit(1)
    .get();

  if (inviteQuery.empty) {
    throw new functions.https.HttpsError('not-found', 'Invalid or expired invitation token');
  }

  const inviteDoc = inviteQuery.docs[0];
  const invitation = inviteDoc.data();

  // Verify email matches (prevent token hijacking)
  if (invitation.email !== userEmail.toLowerCase()) {
    throw new functions.https.HttpsError('permission-denied', 'Invitation email does not match authenticated user');
  }

  // Check if invitation has expired
  if (invitation.expiresAt.toDate() < new Date()) {
    // Mark as expired to prevent future use (prevents replay attacks)
    await inviteDoc.ref.update({ status: 'expired' });
    throw new functions.https.HttpsError('deadline-exceeded', 'Invitation has expired');
  }

  // Additional security: Check if token was created recently enough
  // Tokens older than 30 days are automatically invalid (defense in depth)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  if (invitation.createdAt.toDate() < thirtyDaysAgo) {
    await inviteDoc.ref.update({ status: 'expired' });
    throw new functions.https.HttpsError('deadline-exceeded', 'Invitation token is too old');
  }

  return { invitation, inviteDocRef: inviteDoc.ref };
};

/**
 * Create email transporter with proper SMTP configuration
 * Includes connection validation and error handling
 */
const createEmailTransporter = () => {
  const emailConfig = getEmailConfig();
  
  const smtpConfig = {
    host: emailConfig.host,
    port: emailConfig.port,
    secure: false, // true for 465, false for other ports
    auth: {
      user: emailConfig.user,
      pass: emailConfig.pass
    },
    // Add connection timeout and retry settings
    connectionTimeout: 10000, // 10 seconds
    greetingTimeout: 5000,     // 5 seconds
    socketTimeout: 10000       // 10 seconds
  };

  // Validate configuration
  if (!emailConfig.isConfigured) {
    functions.logger.warn('Email configuration incomplete - email sending will fail', {
      hasUser: !!emailConfig.user,
      hasPass: !!emailConfig.pass,
      host: emailConfig.host,
      port: emailConfig.port
    });
  }
  
  return nodemailer.createTransport(smtpConfig);
};

/**
 * Send email with comprehensive error handling and fallback behavior
 * @param {Object} mailOptions - Email options (from, to, subject, html)
 * @param {string} context - Context for logging (e.g., 'invitation', 'notification')
 * @returns {Promise<Object>} Result object with success status and details
 */
const sendEmailWithFallback = async (mailOptions, context = 'email') => {
  const emailConfig = getEmailConfig();
  
  // Check if email is configured
  if (!emailConfig.isConfigured) {
    const message = `Email service not configured - ${context} email not sent`;
    functions.logger.warn(message, { 
      to: mailOptions.to,
      subject: mailOptions.subject,
      context 
    });
    
    // In development, provide helpful fallback behavior
    if (process.env.NODE_ENV !== 'production') {
      functions.logger.info(`Development fallback: ${context} email content`, {
        to: mailOptions.to,
        subject: mailOptions.subject,
        acceptUrl: extractAcceptUrlFromHtml(mailOptions.html)
      });
      
      return {
        success: false,
        error: 'EMAIL_NOT_CONFIGURED',
        message: 'Email service not configured (development mode)',
        fallbackProvided: true
      };
    }
    
    return {
      success: false,
      error: 'EMAIL_NOT_CONFIGURED',
      message: 'Email service not configured'
    };
  }

  try {
    const transporter = createEmailTransporter();
    
    // Verify SMTP connection before sending (optional, can be disabled for performance)
    try {
      await transporter.verify();
      functions.logger.debug('SMTP connection verified successfully');
    } catch (verifyError) {
      functions.logger.warn('SMTP verification failed, attempting to send anyway', { 
        error: verifyError.message 
      });
      // Continue with sending - verification failure doesn't always mean sending will fail
    }
    
    // Send the email
    const info = await transporter.sendMail(mailOptions);
    
    functions.logger.info(`${context} email sent successfully`, { 
      to: mailOptions.to,
      subject: mailOptions.subject,
      messageId: info.messageId,
      response: info.response
    });
    
    return {
      success: true,
      messageId: info.messageId,
      response: info.response
    };
    
  } catch (error) {
    // Categorize email errors for better handling
    let errorCategory = 'UNKNOWN';
    let shouldRetry = false;
    
    if (error.code === 'ECONNECTION' || error.code === 'ETIMEDOUT') {
      errorCategory = 'CONNECTION_ERROR';
      shouldRetry = true;
    } else if (error.code === 'EAUTH' || error.responseCode === 535) {
      errorCategory = 'AUTHENTICATION_ERROR';
      shouldRetry = false;
    } else if (error.responseCode >= 400 && error.responseCode < 500) {
      errorCategory = 'CLIENT_ERROR';
      shouldRetry = false;
    } else if (error.responseCode >= 500) {
      errorCategory = 'SERVER_ERROR';
      shouldRetry = true;
    }
    
    functions.logger.error(`${context} email sending failed`, { 
      error: error.message,
      code: error.code,
      responseCode: error.responseCode,
      category: errorCategory,
      shouldRetry,
      to: mailOptions.to,
      subject: mailOptions.subject
    });
    
    // In development, provide helpful fallback
    if (process.env.NODE_ENV !== 'production') {
      functions.logger.info(`Development fallback: ${context} email would have been sent`, {
        to: mailOptions.to,
        subject: mailOptions.subject,
        acceptUrl: extractAcceptUrlFromHtml(mailOptions.html),
        originalError: error.message
      });
      
      return {
        success: false,
        error: errorCategory,
        message: `Email sending failed (development mode): ${error.message}`,
        fallbackProvided: true,
        shouldRetry
      };
    }
    
    return {
      success: false,
      error: errorCategory,
      message: error.message,
      shouldRetry
    };
  }
};

/**
 * Extract accept URL from HTML email content for logging purposes
 * @param {string} html - HTML email content
 * @returns {string|null} Extracted URL or null if not found
 */
const extractAcceptUrlFromHtml = (html) => {
  if (!html) return null;
  
  try {
    const urlMatch = html.match(/href="([^"]*accept-invite[^"]*)"/);
    return urlMatch ? urlMatch[1] : null;
  } catch (error) {
    return null;
  }
};

/**
 * Generate HTML email template for invitations
 * Creates professional, responsive email template with team and inviter information
 */
const generateInvitationEmailTemplate = (data) => {
  // Escape HTML to prevent injection attacks
  const escapeHtml = (text) => {
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, (m) => map[m]);
  };

  const safeTeamName = escapeHtml(data.teamName || 'Unknown Team');
  const safeInviterName = escapeHtml(data.inviterName || 'Someone');
  const safeAcceptUrl = escapeHtml(data.acceptUrl || '#');
  const safeExpirationDate = escapeHtml(data.expirationDate || 'Unknown');
  const safeRole = escapeHtml(data.role || 'member');

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Team Invitation - ${safeTeamName}</title>
      <style>
        /* Reset styles */
        * { margin: 0; padding: 0; box-sizing: border-box; }
        
        /* Base styles */
        body { 
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif; 
          line-height: 1.6; 
          color: #333333; 
          background-color: #f5f5f5;
          margin: 0;
          padding: 20px;
        }
        
        /* Container */
        .container { 
          max-width: 600px; 
          margin: 0 auto; 
          background-color: #ffffff;
          border-radius: 8px;
          box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
          overflow: hidden;
        }
        
        /* Header */
        .header { 
          background: linear-gradient(135deg, #4CAF50 0%, #45a049 100%);
          color: white; 
          padding: 30px 20px; 
          text-align: center; 
        }
        .header h1 { 
          font-size: 24px; 
          font-weight: 600; 
          margin-bottom: 8px;
        }
        .header p { 
          font-size: 16px; 
          opacity: 0.9; 
        }
        
        /* Content */
        .content { 
          padding: 30px 20px; 
          background-color: #ffffff; 
        }
        .content p { 
          margin-bottom: 16px; 
          font-size: 16px;
        }
        .team-info {
          background-color: #f8f9fa;
          border-left: 4px solid #4CAF50;
          padding: 16px;
          margin: 20px 0;
          border-radius: 4px;
        }
        .team-info h3 {
          color: #4CAF50;
          margin-bottom: 8px;
          font-size: 18px;
        }
        .role-badge {
          display: inline-block;
          background-color: #e3f2fd;
          color: #1976d2;
          padding: 4px 12px;
          border-radius: 16px;
          font-size: 14px;
          font-weight: 500;
          text-transform: capitalize;
        }
        
        /* Button */
        .button-container { 
          text-align: center; 
          margin: 30px 0; 
        }
        .button { 
          display: inline-block; 
          padding: 14px 28px; 
          background: linear-gradient(135deg, #4CAF50 0%, #45a049 100%);
          color: white; 
          text-decoration: none; 
          border-radius: 6px; 
          font-weight: 600;
          font-size: 16px;
          transition: transform 0.2s ease;
        }
        .button:hover {
          transform: translateY(-1px);
        }
        
        /* Link fallback */
        .link-fallback {
          background-color: #f8f9fa;
          padding: 16px;
          border-radius: 4px;
          margin: 20px 0;
          border: 1px solid #e9ecef;
        }
        .link-fallback p {
          margin-bottom: 8px;
          font-size: 14px;
          color: #666;
        }
        .link-fallback a {
          color: #4CAF50;
          word-break: break-all;
          font-size: 14px;
        }
        
        /* Expiration notice */
        .expiration-notice {
          background-color: #fff3cd;
          border: 1px solid #ffeaa7;
          color: #856404;
          padding: 12px;
          border-radius: 4px;
          margin: 20px 0;
          font-size: 14px;
        }
        
        /* Footer */
        .footer { 
          padding: 20px; 
          text-align: center; 
          background-color: #f8f9fa;
          border-top: 1px solid #e9ecef;
        }
        .footer p { 
          color: #666; 
          font-size: 14px; 
          margin-bottom: 8px;
        }
        
        /* Responsive */
        @media only screen and (max-width: 600px) {
          body { padding: 10px; }
          .container { margin: 0; }
          .header { padding: 20px 15px; }
          .content { padding: 20px 15px; }
          .header h1 { font-size: 20px; }
          .button { padding: 12px 24px; font-size: 14px; }
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>🎉 You're Invited!</h1>
          <p>Join your team and start collaborating</p>
        </div>
        
        <div class="content">
          <p>Hello!</p>
          
          <p><strong>${safeInviterName}</strong> has invited you to join their team on Team Task Manager.</p>
          
          <div class="team-info">
            <h3>📋 ${safeTeamName}</h3>
            <p>Role: <span class="role-badge">${safeRole}</span></p>
          </div>
          
          <p>Click the button below to accept your invitation and start collaborating:</p>
          
          <div class="button-container">
            <a href="${safeAcceptUrl}" class="button">Accept Invitation</a>
          </div>
          
          <div class="link-fallback">
            <p>Button not working? Copy and paste this link into your browser:</p>
            <a href="${safeAcceptUrl}">${safeAcceptUrl}</a>
          </div>
          
          <div class="expiration-notice">
            <strong>⏰ Important:</strong> This invitation will expire on <strong>${safeExpirationDate}</strong>. 
            Please accept it before then to join the team.
          </div>
          
          <p>Once you accept, you'll be able to:</p>
          <ul style="margin-left: 20px; margin-bottom: 16px;">
            <li>View and manage team tasks</li>
            <li>Collaborate with team members</li>
            <li>Track project progress</li>
            ${safeRole === 'admin' ? '<li>Manage team settings and invite others</li>' : ''}
          </ul>
        </div>
        
        <div class="footer">
          <p>If you didn't expect this invitation, you can safely ignore this email.</p>
          <p>This is an automated message from Team Task Manager.</p>
        </div>
      </div>
    </body>
    </html>
  `;
};

/**
 * Callable function to send team invitation via email
 */
const sendInvite = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.teamId || !data.email || !data.role) {
    throw new functions.https.HttpsError('invalid-argument', 'Team ID, email, and role are required');
  }

  if (!['admin', 'member'].includes(data.role)) {
    throw new functions.https.HttpsError('invalid-argument', 'Role must be admin or member');
  }

  try {
    const inviterId = context.auth.uid;
    
    // Verify inviter is team admin
    const inviterMemberDoc = await db.collection('teams').doc(data.teamId)
      .collection('members').doc(inviterId).get();
    
    if (!inviterMemberDoc.exists || inviterMemberDoc.data()?.role !== 'admin') {
      throw new functions.https.HttpsError('permission-denied', 'Only team admins can send invitations');
    }

    // Check for existing pending invitation to prevent duplicates
    const existingInviteQuery = await db.collection('invitations')
      .where('teamId', '==', data.teamId)
      .where('email', '==', data.email.toLowerCase())
      .where('status', '==', 'pending')
      .get();

    if (!existingInviteQuery.empty) {
      throw new functions.https.HttpsError('already-exists', 'A pending invitation already exists for this email address');
    }

    // Also check if user is already a team member
    const userQuery = await db.collection('users')
      .where('email', '==', data.email.toLowerCase())
      .limit(1)
      .get();

    if (!userQuery.empty) {
      const existingUserId = userQuery.docs[0].id;
      const memberDoc = await db.collection('teams').doc(data.teamId)
        .collection('members').doc(existingUserId).get();
      
      if (memberDoc.exists) {
        throw new functions.https.HttpsError('already-exists', 'User is already a member of this team');
      }
    }

    // Get team and inviter details
    const [teamDoc, inviterDoc] = await Promise.all([
      db.collection('teams').doc(data.teamId).get(),
      db.collection('users').doc(inviterId).get()
    ]);

    if (!teamDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Team not found');
    }

    const teamData = teamDoc.data();
    const inviterData = inviterDoc.data();
    
    // Create invitation document
    const token = generateSecureToken();
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
    );

    const invitation = {
      teamId: data.teamId,
      email: data.email.toLowerCase(),
      role: data.role,
      token,
      status: 'pending',
      createdBy: inviterId,
      createdAt: admin.firestore.Timestamp.now(),
      expiresAt
    };

    const inviteRef = await db.collection('invitations').add(invitation);

    // Prepare email data
    const appConfig = getAppConfig();
    const acceptUrl = `${appConfig.frontendUrl}/accept-invite?token=${token}`;
    const emailData = {
      teamName: teamData?.name || 'Unknown Team',
      inviterName: inviterData?.name || 'Someone',
      acceptUrl,
      expirationDate: expiresAt.toDate().toLocaleDateString(),
      role: data.role
    };

    // Send email (with comprehensive error handling and fallback)
    const emailTemplate = generateInvitationEmailTemplate(emailData);
    const emailConfig = getEmailConfig();

    const mailOptions = {
      from: emailConfig.from,
      to: data.email,
      subject: `Invitation to join "${emailData.teamName}"`,
      html: emailTemplate
    };

    const emailResult = await sendEmailWithFallback(mailOptions, 'invitation');
    
    // Determine response based on email result
    let responseMessage = 'Invitation sent successfully';
    let responseData = { 
      success: true, 
      invitationId: inviteRef.id,
      message: responseMessage 
    };
    
    if (!emailResult.success) {
      // Email failed but invitation was created - this is still a partial success
      if (emailResult.fallbackProvided) {
        responseMessage = 'Invitation created successfully. Email service unavailable in development mode.';
        responseData.emailStatus = 'fallback_provided';
        responseData.emailError = emailResult.error;
      } else {
        responseMessage = 'Invitation created successfully, but email delivery failed. Please share the invitation link manually.';
        responseData.emailStatus = 'failed';
        responseData.emailError = emailResult.error;
        responseData.shouldRetryEmail = emailResult.shouldRetry;
      }
      responseData.message = responseMessage;
      
      // Log the partial success scenario
      functions.logger.warn('Invitation created but email failed', { 
        invitationId: inviteRef.id,
        teamId: data.teamId,
        email: data.email,
        emailError: emailResult.error,
        fallbackProvided: emailResult.fallbackProvided
      });
    } else {
      // Full success - both invitation created and email sent
      functions.logger.info('Invitation sent successfully', { 
        invitationId: inviteRef.id,
        teamId: data.teamId,
        email: data.email,
        messageId: emailResult.messageId
      });
      responseData.emailStatus = 'sent';
      responseData.messageId = emailResult.messageId;
    }

    return responseData;
  } catch (error) {
    functions.logger.error('Error sending invitation:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to send invitation');
  }
});

/**
 * Callable function to accept team invitation
 */
const acceptInvite = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.token) {
    throw new functions.https.HttpsError('invalid-argument', 'Invitation token is required');
  }

  try {
    const userId = context.auth.uid;
    const userEmail = context.auth.token.email;

    if (!userEmail) {
      throw new functions.https.HttpsError('invalid-argument', 'User email is required');
    }

    // Validate token and get invitation details
    const { invitation, inviteDocRef } = await validateInvitationToken(data.token, userEmail);

    // Use transaction to ensure atomicity and prevent race conditions
    await db.runTransaction(async (transaction) => {
      // Double-check invitation status within transaction (prevents race conditions)
      const currentInvite = await transaction.get(inviteDocRef);
      if (!currentInvite.exists || currentInvite.data()?.status !== 'pending') {
        throw new Error('Invitation is no longer valid');
      }

      // Check if user is already a team member (prevents duplicate membership)
      const existingMemberRef = db.collection('teams').doc(invitation.teamId)
        .collection('members').doc(userId);
      const existingMember = await transaction.get(existingMemberRef);
      
      if (existingMember.exists) {
        throw new Error('User is already a team member');
      }

      // Add user to team
      const memberData = {
        role: invitation.role,
        joinedAt: admin.firestore.Timestamp.now(),
        invitedBy: invitation.createdBy
      };
      transaction.set(existingMemberRef, memberData);

      // Update team member count
      const teamRef = db.collection('teams').doc(invitation.teamId);
      transaction.update(teamRef, {
        memberCount: admin.firestore.FieldValue.increment(1)
      });

      // Mark invitation as accepted (prevents replay attacks)
      transaction.update(inviteDocRef, {
        status: 'accepted',
        acceptedAt: admin.firestore.Timestamp.now(),
        acceptedBy: userId
      });
    });

    functions.logger.info(`Invitation accepted successfully`, { 
      invitationId: inviteDocRef.id,
      teamId: invitation.teamId,
      userId,
      role: invitation.role 
    });

    return { 
      success: true, 
      teamId: invitation.teamId,
      role: invitation.role,
      message: 'Invitation accepted successfully' 
    };
  } catch (error) {
    functions.logger.error('Error accepting invitation:', error);
    
    // Handle specific transaction errors
    if (error instanceof Error) {
      if (error.message === 'Invitation is no longer valid') {
        throw new functions.https.HttpsError('failed-precondition', 'Invitation is no longer valid');
      }
      if (error.message === 'User is already a team member') {
        throw new functions.https.HttpsError('already-exists', 'You are already a member of this team');
      }
    }
    
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to accept invitation');
  }
});

/**
 * Callable function to get invitation details for display
 */
const getInviteDetails = functions.https.onCall(async (data, context) => {
  // Validate input
  if (!data.token) {
    throw new functions.https.HttpsError('invalid-argument', 'Invitation token is required');
  }

  try {
    // Find invitation by token
    const inviteQuery = await db.collection('invitations')
      .where('token', '==', data.token)
      .limit(1)
      .get();

    if (inviteQuery.empty) {
      throw new functions.https.HttpsError('not-found', 'Invalid invitation token');
    }

    const inviteDoc = inviteQuery.docs[0];
    const invitation = inviteDoc.data();

    // Get team details
    const teamDoc = await db.collection('teams').doc(invitation.teamId).get();
    if (!teamDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Team not found');
    }

    // Get inviter details
    const inviterDoc = await db.collection('users').doc(invitation.createdBy).get();
    const teamData = teamDoc.data();
    const inviterData = inviterDoc.data();

    // Check if invitation has expired
    const isExpired = invitation.expiresAt.toDate() < new Date();
    if (isExpired && invitation.status === 'pending') {
      await inviteDoc.ref.update({ status: 'expired' });
    }

    return { 
      success: true, 
      invitation: {
        teamName: teamData?.name || 'Unknown Team',
        teamDescription: teamData?.description || '',
        inviterName: inviterData?.name || 'Someone',
        role: invitation.role,
        email: invitation.email,
        status: isExpired ? 'expired' : invitation.status,
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt
      }
    };
  } catch (error) {
    functions.logger.error('Error getting invitation details:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to get invitation details');
  }
});

// Export functions
module.exports = {
  sendInvite,
  acceptInvite,
  getInviteDetails
};