const functions = require('firebase-functions');
const admin = require('firebase-admin');

/**
 * Callable function to create a new team with creator as admin
 */
const createTeam = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.name || typeof data.name !== 'string') {
    throw new functions.https.HttpsError('invalid-argument', 'Team name is required');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    const FieldValue = admin.firestore.FieldValue;
    const Timestamp = admin.firestore.Timestamp;
    
    const teamData = {
      name: data.name.trim(),
      description: data.description || '',
      createdBy: userId,
      createdAt: Timestamp.now(),
      memberCount: 1
    };

    // Use transaction to ensure atomicity
    const result = await admin.firestore().runTransaction(async (transaction) => {
      // Create team document
      const teamRef = admin.firestore().collection('teams').doc();
      transaction.set(teamRef, teamData);

      // Add creator as admin member
      const memberRef = teamRef.collection('members').doc(userId);
      const memberData = {
        role: 'admin',
        joinedAt: Timestamp.now()
      };
      transaction.set(memberRef, memberData);

      return teamRef.id;
    });

    functions.logger.info(`Team created: ${result}`, { createdBy: userId, teamName: data.name });
    
    return { 
      success: true, 
      teamId: result,
      message: 'Team created successfully' 
    };
  } catch (error) {
    functions.logger.error('Error creating team:', error);
    throw new functions.https.HttpsError('internal', 'Failed to create team');
  }
});

/**
 * Callable function to get user's teams with role information
 */
const getTeams = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    const teams = [];

    // Query all teams where user is a member
    const teamsSnapshot = await db.collectionGroup('members')
      .where(admin.firestore.FieldPath.documentId(), '==', userId)
      .get();

    // Get team details for each membership
    for (const memberDoc of teamsSnapshot.docs) {
      const teamId = memberDoc.ref.parent.parent.id;
      const memberData = memberDoc.data();
      
      const teamDoc = await db.collection('teams').doc(teamId).get();
      if (teamDoc.exists) {
        const teamData = teamDoc.data();
        teams.push({
          ...teamData,
          id: teamId,
          userRole: memberData.role
        });
      }
    }

    return { success: true, teams };
  } catch (error) {
    functions.logger.error('Error getting teams:', error);
    throw new functions.https.HttpsError('internal', 'Failed to get teams');
  }
});

/**
 * Internal function to add a team member (used by invitation system)
 */
const addTeamMember = async (teamId, userId, role, invitedBy) => {
  const db = admin.firestore();
  const FieldValue = admin.firestore.FieldValue;
  const Timestamp = admin.firestore.Timestamp;
  
  await db.runTransaction(async (transaction) => {
    const teamRef = db.collection('teams').doc(teamId);
    const memberRef = teamRef.collection('members').doc(userId);
    
    // Check if member already exists
    const existingMember = await transaction.get(memberRef);
    if (existingMember.exists) {
      throw new Error('User is already a team member');
    }

    // Add member
    const memberData = {
      role,
      joinedAt: Timestamp.now(),
      invitedBy
    };
    transaction.set(memberRef, memberData);

    // Update member count
    transaction.update(teamRef, {
      memberCount: FieldValue.increment(1)
    });
  });
};

/**
 * Callable function to remove a team member (admin only)
 */
const removeTeamMember = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.teamId || !data.userId) {
    throw new functions.https.HttpsError('invalid-argument', 'Team ID and User ID are required');
  }

  try {
    const requesterId = context.auth.uid;
    const db = admin.firestore();
    const FieldValue = admin.firestore.FieldValue;
    
    // Verify requester is admin
    const requesterMemberDoc = await db.collection('teams').doc(data.teamId)
      .collection('members').doc(requesterId).get();
    
    if (!requesterMemberDoc.exists || requesterMemberDoc.data()?.role !== 'admin') {
      throw new functions.https.HttpsError('permission-denied', 'Only team admins can remove members');
    }

    // Remove member atomically
    await db.runTransaction(async (transaction) => {
      const teamRef = db.collection('teams').doc(data.teamId);
      const memberRef = teamRef.collection('members').doc(data.userId);
      
      // Check if member exists
      const memberDoc = await transaction.get(memberRef);
      if (!memberDoc.exists) {
        throw new Error('Member not found');
      }

      // Remove member
      transaction.delete(memberRef);

      // Update member count
      transaction.update(teamRef, {
        memberCount: FieldValue.increment(-1)
      });
    });

    functions.logger.info(`Member removed from team`, { 
      teamId: data.teamId, 
      removedUserId: data.userId, 
      removedBy: requesterId 
    });
    
    return { success: true, message: 'Member removed successfully' };
  } catch (error) {
    functions.logger.error('Error removing team member:', error);
    if (error instanceof Error && error.message === 'Member not found') {
      throw new functions.https.HttpsError('not-found', 'Member not found');
    }
    throw new functions.https.HttpsError('internal', 'Failed to remove team member');
  }
});

/**
 * Callable function to get team details with member list
 */
const getTeamDetails = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.teamId) {
    throw new functions.https.HttpsError('invalid-argument', 'Team ID is required');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    
    // Verify user is team member
    const memberDoc = await db.collection('teams').doc(data.teamId)
      .collection('members').doc(userId).get();
    
    if (!memberDoc.exists) {
      throw new functions.https.HttpsError('permission-denied', 'Access denied: not a team member');
    }

    // Get team details
    const teamDoc = await db.collection('teams').doc(data.teamId).get();
    if (!teamDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Team not found');
    }

    // Get all team members
    const membersSnapshot = await db.collection('teams').doc(data.teamId)
      .collection('members').get();
    
    const members = await Promise.all(
      membersSnapshot.docs.map(async (memberDoc) => {
        const memberData = memberDoc.data();
        const userDoc = await db.collection('users').doc(memberDoc.id).get();
        const userData = userDoc.data();
        
        return {
          id: memberDoc.id,
          name: userData?.name || 'Unknown User',
          email: userData?.email || '',
          role: memberData.role,
          joinedAt: memberData.joinedAt
        };
      })
    );

    const teamData = teamDoc.data();
    const userRole = memberDoc.data()?.role;

    return { 
      success: true, 
      team: {
        ...teamData,
        id: data.teamId,
        userRole,
        members
      }
    };
  } catch (error) {
    functions.logger.error('Error getting team details:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to get team details');
  }
});

// Export functions
module.exports = {
  createTeam,
  getTeams,
  addTeamMember,
  removeTeamMember,
  getTeamDetails
};