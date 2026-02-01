const functions = require('firebase-functions');
const admin = require('firebase-admin');

/**
 * Verify user is a team member and return their role
 */
const verifyTeamMembership = async (teamId, userId) => {
  const db = admin.firestore();
  const memberDoc = await db.collection('teams').doc(teamId)
    .collection('members').doc(userId).get();
  
  if (!memberDoc.exists) {
    throw new functions.https.HttpsError('permission-denied', 'Access denied: not a team member');
  }
  
  return memberDoc.data()?.role;
};

/**
 * Callable function to create a new task in a team
 */
const createTask = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.teamId || !data.title) {
    throw new functions.https.HttpsError('invalid-argument', 'Team ID and title are required');
  }

  if (data.status && !['todo', 'in-progress', 'completed'].includes(data.status)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid task status');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    const Timestamp = admin.firestore.Timestamp;
    
    // Verify user is team member
    await verifyTeamMembership(data.teamId, userId);

    // Validate assignedTo user is team member if provided
    if (data.assignedTo) {
      await verifyTeamMembership(data.teamId, data.assignedTo);
    }

    const taskData = {
      title: data.title.trim(),
      description: data.description || '',
      status: data.status || 'todo',
      assignedTo: data.assignedTo || null,
      createdBy: userId,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now()
    };

    const taskRef = await db.collection('teams').doc(data.teamId)
      .collection('tasks').add(taskData);

    functions.logger.info(`Task created`, { 
      taskId: taskRef.id,
      teamId: data.teamId,
      createdBy: userId 
    });

    return { 
      success: true, 
      taskId: taskRef.id,
      message: 'Task created successfully' 
    };
  } catch (error) {
    functions.logger.error('Error creating task:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to create task');
  }
});

/**
 * Callable function to update a task
 */
const updateTask = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.teamId || !data.taskId) {
    throw new functions.https.HttpsError('invalid-argument', 'Team ID and Task ID are required');
  }

  if (data.status && !['todo', 'in-progress', 'completed'].includes(data.status)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid task status');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    const Timestamp = admin.firestore.Timestamp;
    
    // Verify user is team member
    const userRole = await verifyTeamMembership(data.teamId, userId);

    // Get current task
    const taskRef = db.collection('teams').doc(data.teamId).collection('tasks').doc(data.taskId);
    const taskDoc = await taskRef.get();
    
    if (!taskDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Task not found');
    }

    const currentTask = taskDoc.data();

    // Check permissions: admins can edit any task, members can only edit their own tasks
    if (userRole !== 'admin' && currentTask.createdBy !== userId) {
      throw new functions.https.HttpsError('permission-denied', 'You can only edit tasks you created');
    }

    // Validate assignedTo user is team member if provided
    if (data.assignedTo) {
      await verifyTeamMembership(data.teamId, data.assignedTo);
    }

    // Prepare update data
    const updateData = {
      updatedAt: Timestamp.now()
    };

    if (data.title !== undefined) updateData.title = data.title.trim();
    if (data.description !== undefined) updateData.description = data.description;
    if (data.status !== undefined) updateData.status = data.status;
    if (data.assignedTo !== undefined) updateData.assignedTo = data.assignedTo;

    await taskRef.update(updateData);

    functions.logger.info(`Task updated`, { 
      taskId: data.taskId,
      teamId: data.teamId,
      updatedBy: userId 
    });

    return { 
      success: true, 
      message: 'Task updated successfully' 
    };
  } catch (error) {
    functions.logger.error('Error updating task:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to update task');
  }
});

/**
 * Callable function to delete a task
 */
const deleteTask = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  // Validate input
  if (!data.teamId || !data.taskId) {
    throw new functions.https.HttpsError('invalid-argument', 'Team ID and Task ID are required');
  }

  try {
    const userId = context.auth.uid;
    const db = admin.firestore();
    
    // Verify user is team member
    const userRole = await verifyTeamMembership(data.teamId, userId);

    // Get current task
    const taskRef = db.collection('teams').doc(data.teamId).collection('tasks').doc(data.taskId);
    const taskDoc = await taskRef.get();
    
    if (!taskDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Task not found');
    }

    const currentTask = taskDoc.data();

    // Check permissions: admins can delete any task, members can only delete their own tasks
    if (userRole !== 'admin' && currentTask.createdBy !== userId) {
      throw new functions.https.HttpsError('permission-denied', 'You can only delete tasks you created or be an admin');
    }

    await taskRef.delete();

    functions.logger.info(`Task deleted`, { 
      taskId: data.taskId,
      teamId: data.teamId,
      deletedBy: userId 
    });

    return { 
      success: true, 
      message: 'Task deleted successfully' 
    };
  } catch (error) {
    functions.logger.error('Error deleting task:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to delete task');
  }
});

/**
 * Callable function to get all tasks for a team
 */
const getTeamTasks = functions.https.onCall(async (data, context) => {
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
    await verifyTeamMembership(data.teamId, userId);

    // Get all tasks for the team
    const tasksSnapshot = await db.collection('teams').doc(data.teamId)
      .collection('tasks')
      .orderBy('createdAt', 'desc')
      .get();

    // Get user details for creators and assignees
    const userIds = new Set();
    tasksSnapshot.docs.forEach(doc => {
      const task = doc.data();
      userIds.add(task.createdBy);
      if (task.assignedTo) userIds.add(task.assignedTo);
    });

    const userDocs = await Promise.all(
      Array.from(userIds).map(id => db.collection('users').doc(id).get())
    );

    const userMap = new Map();
    userDocs.forEach(doc => {
      if (doc.exists) {
        userMap.set(doc.id, doc.data());
      }
    });

    // Build tasks with user information
    const tasks = tasksSnapshot.docs.map(doc => {
      const task = doc.data();
      const creator = userMap.get(task.createdBy);
      const assignee = task.assignedTo ? userMap.get(task.assignedTo) : null;

      return {
        ...task,
        id: doc.id,
        createdByName: creator?.name || 'Unknown User',
        assignedToName: assignee?.name || null
      };
    });

    return { 
      success: true, 
      tasks 
    };
  } catch (error) {
    functions.logger.error('Error getting team tasks:', error);
    if (error instanceof functions.https.HttpsError) {
      throw error;
    }
    throw new functions.https.HttpsError('internal', 'Failed to get team tasks');
  }
});

// Export functions
module.exports = {
  createTask,
  updateTask,
  deleteTask,
  getTeamTasks
};