const admin = require('firebase-admin');

// Initialize Firebase Admin SDK
admin.initializeApp();

// Initialize and validate environment configuration
const { initializeEnvironment } = require('./src/config');
initializeEnvironment();

// Export authentication functions
const { onUserCreate, updateLastLogin } = require('./src/auth');
exports.onUserCreate = onUserCreate;
exports.updateLastLogin = updateLastLogin;

// Export team management functions  
const { createTeam, getTeams, addTeamMember, removeTeamMember, getTeamDetails } = require('./src/teams');
exports.createTeam = createTeam;
exports.getTeams = getTeams;
exports.addTeamMember = addTeamMember;
exports.removeTeamMember = removeTeamMember;
exports.getTeamDetails = getTeamDetails;

// Export invitation system functions
const { sendInvite, acceptInvite, getInviteDetails } = require('./src/invitations');
exports.sendInvite = sendInvite;
exports.acceptInvite = acceptInvite;
exports.getInviteDetails = getInviteDetails;

// Export task management functions
const { createTask, updateTask, deleteTask, getTeamTasks } = require('./src/tasks');
exports.createTask = createTask;
exports.updateTask = updateTask;
exports.deleteTask = deleteTask;
exports.getTeamTasks = getTeamTasks;