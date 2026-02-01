import { collection, addDoc, getDocs, serverTimestamp, doc, setDoc, deleteDoc, query, where, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';

// Generate a simple random token
const generateInviteToken = () => {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
};

export const InvitationController = {
  async createInvitation(inviteData) {
    try {
      const token = generateInviteToken();
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7); // Expires in 7 days

      const inviteRef = await addDoc(collection(db, 'invitations'), {
        teamId: inviteData.teamId,
        teamName: inviteData.teamName,
        email: inviteData.email.toLowerCase(),
        role: inviteData.role || 'member',
        token: token,
        status: 'pending',
        createdBy: inviteData.createdBy,
        inviterName: inviteData.inviterName,
        createdAt: serverTimestamp(),
        expiresAt: expiresAt
      });

      // Generate invitation link
      const inviteLink = `${window.location.origin}/accept-invite?token=${token}`;

      return { 
        success: true, 
        data: { 
          invitationId: inviteRef.id, 
          token,
          inviteLink 
        } 
      };
    } catch (error) {
      console.error('InvitationController.createInvitation error:', error);
      return { success: false, error: error.message };
    }
  },

  async getTeamInvitations(teamId) {
    try {
      const invitationsRef = collection(db, 'invitations');
      const q = query(invitationsRef, where('teamId', '==', teamId));
      const querySnapshot = await getDocs(q);
      
      const invitations = querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        expiresAt: doc.data().expiresAt?.toDate?.() || doc.data().expiresAt,
        createdAt: doc.data().createdAt?.toDate?.() || doc.data().createdAt
      }));

      return { success: true, data: invitations };
    } catch (error) {
      console.error('InvitationController.getTeamInvitations error:', error);
      return { success: false, error: error.message };
    }
  },

  async deleteInvitation(invitationId) {
    try {
      await deleteDoc(doc(db, 'invitations', invitationId));
      return { success: true };
    } catch (error) {
      console.error('InvitationController.deleteInvitation error:', error);
      return { success: false, error: error.message };
    }
  }
};

// Generate a simple team join code
const generateTeamCode = () => {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
};

export const TeamController = {
  async createTeam(teamData) {
    try {
      const teamCode = generateTeamCode();
      
      // Create team document
      const teamRef = await addDoc(collection(db, 'teams'), {
        name: teamData.name,
        description: teamData.description,
        createdBy: teamData.userId,
        teamCode: teamCode,
        createdAt: serverTimestamp(),
        memberCount: 1
      });

      // Add creator as admin member
      await setDoc(doc(db, 'teams', teamRef.id, 'members', teamData.userId), {
        role: 'admin',
        joinedAt: serverTimestamp()
      });

      return { success: true, data: { teamId: teamRef.id, teamCode } };
    } catch (error) {
      console.error('TeamController.createTeam error:', error);
      return { success: false, error: error.message };
    }
  },

  async joinTeamByCode(teamCode, userId) {
    try {
      // Find team by code
      const teamsRef = collection(db, 'teams');
      const q = query(teamsRef, where('teamCode', '==', teamCode.toUpperCase()));
      const querySnapshot = await getDocs(q);
      
      if (querySnapshot.empty) {
        return { success: false, error: 'Invalid team code' };
      }
      
      const teamDoc = querySnapshot.docs[0];
      const teamData = teamDoc.data();
      
      // Check if user is already a member
      const memberDoc = await getDocs(collection(db, 'teams', teamDoc.id, 'members'));
      const existingMember = memberDoc.docs.find(doc => doc.id === userId);
      
      if (existingMember) {
        return { success: false, error: 'You are already a member of this team' };
      }
      
      // Add user as member
      await setDoc(doc(db, 'teams', teamDoc.id, 'members', userId), {
        role: 'member',
        joinedAt: serverTimestamp()
      });
      
      return { 
        success: true, 
        data: { 
          teamId: teamDoc.id, 
          teamName: teamData.name,
          teamCode: teamData.teamCode
        } 
      };
    } catch (error) {
      console.error('TeamController.joinTeamByCode error:', error);
      return { success: false, error: error.message };
    }
  },

  async getUserTeams(userId) {
    try {
      // Get all teams where user is a member
      const teamsData = [];
      const teamsSnapshot = await getDocs(collection(db, 'teams'));
      
      for (const teamDoc of teamsSnapshot.docs) {
        const memberDoc = await getDocs(collection(db, 'teams', teamDoc.id, 'members'));
        const userMember = memberDoc.docs.find(doc => doc.id === userId);
        
        if (userMember) {
          teamsData.push({
            ...teamDoc.data(),
            id: teamDoc.id,
            userRole: userMember.data().role
          });
        }
      }

      return { success: true, data: teamsData };
    } catch (error) {
      console.error('TeamController.getUserTeams error:', error);
      return { success: false, error: error.message };
    }
  },

  // Real-time listener for user teams
  subscribeToUserTeams(userId, callback) {
    const teamsRef = collection(db, 'teams');
    
    return onSnapshot(teamsRef, async (snapshot) => {
      try {
        const teamsData = [];
        
        for (const teamDoc of snapshot.docs) {
          const memberDoc = await getDocs(collection(db, 'teams', teamDoc.id, 'members'));
          const userMember = memberDoc.docs.find(doc => doc.id === userId);
          
          if (userMember) {
            teamsData.push({
              ...teamDoc.data(),
              id: teamDoc.id,
              userRole: userMember.data().role
            });
          }
        }
        
        callback({ success: true, data: teamsData });
      } catch (error) {
        console.error('TeamController.subscribeToUserTeams error:', error);
        callback({ success: false, error: error.message });
      }
    });
  },

  async getTeamDetails(teamId) {
    try {
      const membersSnapshot = await getDocs(collection(db, 'teams', teamId, 'members'));
      const members = membersSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        name: doc.id, // Simplified for now
        email: doc.id + '@example.com' // Simplified for now
      }));

      return { success: true, data: { members } };
    } catch (error) {
      console.error('TeamController.getTeamDetails error:', error);
      return { success: false, error: error.message };
    }
  }
};

export const TaskController = {
  async createTask(taskData) {
    try {
      const taskRef = await addDoc(collection(db, 'teams', taskData.teamId, 'tasks'), {
        title: taskData.title,
        description: taskData.description,
        status: taskData.status || 'todo',
        assignedTo: taskData.assignedTo || null,
        createdBy: taskData.createdBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      return { success: true, data: { taskId: taskRef.id } };
    } catch (error) {
      console.error('TaskController.createTask error:', error);
      return { success: false, error: error.message };
    }
  },

  async getTeamTasks(teamId) {
    try {
      const tasksSnapshot = await getDocs(collection(db, 'teams', teamId, 'tasks'));
      const tasks = tasksSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      return { success: true, data: tasks };
    } catch (error) {
      console.error('TaskController.getTeamTasks error:', error);
      return { success: false, error: error.message };
    }
  },

  // Real-time listener for team tasks
  subscribeToTeamTasks(teamId, callback) {
    const tasksRef = collection(db, 'teams', teamId, 'tasks');
    
    return onSnapshot(tasksRef, (snapshot) => {
      try {
        const tasks = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        
        callback({ success: true, data: tasks });
      } catch (error) {
        console.error('TaskController.subscribeToTeamTasks error:', error);
        callback({ success: false, error: error.message });
      }
    });
  },

  async updateTask(taskId, updates) {
    try {
      const taskRef = doc(db, 'teams', updates.teamId, 'tasks', taskId);
      
      // Only update allowed fields, preserve required ones
      const updateData = {
        updatedAt: serverTimestamp()
      };
      
      if (updates.status) updateData.status = updates.status;
      if (updates.title) updateData.title = updates.title;
      if (updates.description !== undefined) updateData.description = updates.description;
      if (updates.assignedTo !== undefined) updateData.assignedTo = updates.assignedTo;
      
      await setDoc(taskRef, updateData, { merge: true });

      return { success: true };
    } catch (error) {
      console.error('TaskController.updateTask error:', error);
      return { success: false, error: error.message };
    }
  },

  async deleteTask(taskId, teamId) {
    try {
      const taskRef = doc(db, 'teams', teamId, 'tasks', taskId);
      await deleteDoc(taskRef);

      return { success: true };
    } catch (error) {
      console.error('TaskController.deleteTask error:', error);
      return { success: false, error: error.message };
    }
  }
};