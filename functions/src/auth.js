const functions = require('firebase-functions');
const admin = require('firebase-admin');

/**
 * Trigger function that automatically creates a user profile when a new user signs up
 */
const onUserCreate = functions.auth.user().onCreate(async (user) => {
  try {
    const db = admin.firestore();
    const Timestamp = admin.firestore.Timestamp;
    
    const userProfile = {
      name: user.displayName || user.email?.split('@')[0] || 'Unknown User',
      email: user.email || '',
      photoURL: user.photoURL || null,
      provider: user.providerData[0]?.providerId || 'email',
      createdAt: Timestamp.now(),
      lastLoginAt: Timestamp.now()
    };

    await db.collection('users').doc(user.uid).set(userProfile);
    
    functions.logger.info(`User profile created for ${user.uid}`, { email: user.email });
  } catch (error) {
    functions.logger.error('Error creating user profile:', error);
    // Don't throw error to prevent blocking user creation
  }
});

/**
 * Callable function to update user's last login timestamp
 */
const updateLastLogin = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    const Timestamp = admin.firestore.Timestamp;
    
    await db.collection('users').doc(userId).update({
      lastLoginAt: Timestamp.now()
    });

    functions.logger.info(`Last login updated for user ${userId}`);
    
    return { success: true, message: 'Last login timestamp updated' };
  } catch (error) {
    functions.logger.error('Error updating last login:', error);
    throw new functions.https.HttpsError('internal', 'Failed to update last login timestamp');
  }
});

// Export functions
module.exports = {
  onUserCreate,
  updateLastLogin
};