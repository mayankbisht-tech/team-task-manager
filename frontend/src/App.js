import React, { useState, useEffect } from 'react';
import { auth } from './firebase';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged 
} from 'firebase/auth';
import { TeamController, TaskController } from './controllers';
import './App.css';

// Notification Component
const Notification = ({ message, type, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(onClose, 5000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div className={`notification notification-${type}`}>
      <span>{message}</span>
      <button onClick={onClose} className="notification-close">×</button>
    </div>
  );
};

// Loading Spinner Component
const LoadingSpinner = ({ size = 'medium' }) => (
  <div className={`loading-spinner loading-spinner-${size}`}>
    <div className="spinner"></div>
  </div>
);

// Button Component with loading state
const Button = ({ children, loading, disabled, className = '', ...props }) => (
  <button 
    className={`btn ${className}`} 
    disabled={loading || disabled} 
    {...props}
  >
    {loading ? <LoadingSpinner size="small" /> : children}
  </button>
);

function App() {
  // State management
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [teams, setTeams] = useState([]);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [userRole, setUserRole] = useState('member');
  
  // UI State
  const [notification, setNotification] = useState(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showJoinForm, setShowJoinForm] = useState(false);
  const [loadingStates, setLoadingStates] = useState({
    teams: false,
    tasks: false,
    createTeam: false,
    joinTeam: false,
    createTask: false,
    updateTask: false,
    deleteTask: false
  });
  
  // Auth State
  const [authMode, setAuthMode] = useState('login');
  const [authLoading, setAuthLoading] = useState(false);

  const googleProvider = new GoogleAuthProvider();

  // Utility functions
  const showNotification = (message, type = 'info') => {
    setNotification({ message, type });
  };

  const setLoadingState = (key, value) => {
    setLoadingStates(prev => ({ ...prev, [key]: value }));
  };

  // Auth effect with real-time listeners
  useEffect(() => {
    let teamsUnsubscribe = null;
    
    const authUnsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      
      // Clean up previous listener
      if (teamsUnsubscribe) {
        teamsUnsubscribe();
        teamsUnsubscribe = null;
      }
      
      if (user) {
        // Set up real-time listener for teams
        teamsUnsubscribe = TeamController.subscribeToUserTeams(user.uid, (result) => {
          if (result.success) {
            setTeams(result.data || []);
          } else {
            showNotification(`Failed to load teams: ${result.error}`, 'error');
            setTeams([]);
          }
        });
      } else {
        setTeams([]);
        setSelectedTeam(null);
        setTasks([]);
      }
      setLoading(false);
    });
    
    return () => {
      authUnsubscribe();
      if (teamsUnsubscribe) {
        teamsUnsubscribe();
      }
    };
  }, []);

  // Data loading functions
  const loadTeams = async () => {
    if (!user) return;
    
    setLoadingState('teams', true);
    try {
      const result = await TeamController.getUserTeams(user.uid);
      if (result.success) {
        setTeams(result.data || []);
      } else {
        showNotification(`Failed to load teams: ${result.error}`, 'error');
        setTeams([]);
      }
    } catch (error) {
      showNotification(`Error loading teams: ${error.message}`, 'error');
      setTeams([]);
    } finally {
      setLoadingState('teams', false);
    }
  };

  // Real-time task listener
  useEffect(() => {
    let tasksUnsubscribe = null;
    
    if (selectedTeam) {
      setLoadingState('tasks', true);
      tasksUnsubscribe = TaskController.subscribeToTeamTasks(selectedTeam.id, (result) => {
        if (result.success) {
          setTasks(result.data || []);
        } else {
          showNotification(`Failed to load tasks: ${result.error}`, 'error');
          setTasks([]);
        }
        setLoadingState('tasks', false);
      });
    }
    
    return () => {
      if (tasksUnsubscribe) {
        tasksUnsubscribe();
      }
    };
  }, [selectedTeam]);

  const loadTasks = async (teamId) => {
    setLoadingState('tasks', true);
    try {
      const result = await TaskController.getTeamTasks(teamId);
      if (result.success) {
        setTasks(result.data || []);
      } else {
        showNotification(`Failed to load tasks: ${result.error}`, 'error');
        setTasks([]);
      }
    } catch (error) {
      showNotification(`Error loading tasks: ${error.message}`, 'error');
      setTasks([]);
    } finally {
      setLoadingState('tasks', false);
    }
  };

  // Auth handlers
  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    
    const formData = new FormData(e.target);
    const email = formData.get('email');
    const password = formData.get('password');
    const displayName = formData.get('displayName');

    try {
      if (authMode === 'signup') {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        if (displayName) {
          await userCredential.user.updateProfile({ displayName });
        }
        showNotification('Account created successfully!', 'success');
      } else {
        await signInWithEmailAndPassword(auth, email, password);
        showNotification('Logged in successfully!', 'success');
      }
    } catch (error) {
      showNotification(`Authentication failed: ${error.message}`, 'error');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      showNotification('Logged in with Google successfully!', 'success');
    } catch (error) {
      showNotification(`Google sign-in failed: ${error.message}`, 'error');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setTeams([]);
      setSelectedTeam(null);
      setTasks([]);
      setTeamMembers([]);
      showNotification('Logged out successfully', 'success');
    } catch (error) {
      showNotification(`Sign out failed: ${error.message}`, 'error');
    }
  };

  // Team handlers
  const handleCreateTeam = async (e) => {
    e.preventDefault();
    setLoadingState('createTeam', true);
    
    const formData = new FormData(e.target);
    const name = formData.get('teamName');
    const description = formData.get('description');
    
    try {
      const result = await TeamController.createTeam({
        name: name.trim(),
        description: description.trim(),
        userId: user.uid
      });
      
      if (result.success) {
        e.target.reset();
        showNotification(`Team created! Code: ${result.data.teamCode}`, 'success');
        
        // Copy team code to clipboard
        if (navigator.clipboard) {
          navigator.clipboard.writeText(result.data.teamCode);
          showNotification('Team code copied to clipboard!', 'info');
        }
      } else {
        showNotification(`Failed to create team: ${result.error}`, 'error');
      }
    } catch (error) {
      showNotification(`Error creating team: ${error.message}`, 'error');
    } finally {
      setLoadingState('createTeam', false);
    }
  };

  const handleJoinTeam = async (e) => {
    e.preventDefault();
    setLoadingState('joinTeam', true);
    
    const formData = new FormData(e.target);
    const teamCode = formData.get('teamCode');
    
    try {
      const result = await TeamController.joinTeamByCode(teamCode.trim(), user.uid);
      
      if (result.success) {
        e.target.reset();
        showNotification(`Successfully joined ${result.data.teamName}!`, 'success');
      } else {
        showNotification(`Failed to join team: ${result.error}`, 'error');
      }
    } catch (error) {
      showNotification(`Error joining team: ${error.message}`, 'error');
    } finally {
      setLoadingState('joinTeam', false);
    }
  };

  // Task handlers
  const handleCreateTask = async (e) => {
    e.preventDefault();
    setLoadingState('createTask', true);
    
    const formData = new FormData(e.target);
    const title = formData.get('taskTitle');
    const description = formData.get('taskDescription');
    
    try {
      const result = await TaskController.createTask({
        teamId: selectedTeam.id,
        title: title.trim(),
        description: description.trim(),
        status: 'todo',
        assignedTo: null,
        createdBy: user.uid
      });
      
      if (result.success) {
        e.target.reset();
        showNotification('Task created successfully!', 'success');
      } else {
        showNotification(`Failed to create task: ${result.error}`, 'error');
      }
    } catch (error) {
      showNotification(`Error creating task: ${error.message}`, 'error');
    } finally {
      setLoadingState('createTask', false);
    }
  };

  const handleUpdateTask = async (taskId, updates) => {
    setLoadingState('updateTask', true);
    try {
      const result = await TaskController.updateTask(taskId, {
        teamId: selectedTeam.id,
        ...updates
      });
      
      if (result.success) {
        showNotification('Task updated successfully!', 'success');
      } else {
        showNotification(`Failed to update task: ${result.error}`, 'error');
      }
    } catch (error) {
      showNotification(`Error updating task: ${error.message}`, 'error');
    } finally {
      setLoadingState('updateTask', false);
    }
  };

  const handleDeleteTask = async (taskId) => {
    if (!window.confirm('Are you sure you want to delete this task?')) return;
    
    setLoadingState('deleteTask', true);
    try {
      const result = await TaskController.deleteTask(taskId, selectedTeam.id);
      
      if (result.success) {
        showNotification('Task deleted successfully!', 'success');
      } else {
        showNotification(`Failed to delete task: ${result.error}`, 'error');
      }
    } catch (error) {
      showNotification(`Error deleting task: ${error.message}`, 'error');
    } finally {
      setLoadingState('deleteTask', false);
    }
  };

  const selectTeam = (team) => {
    setSelectedTeam(team);
    setUserRole(team.userRole || 'member');
  };

  // Render loading screen
  if (loading) {
    return (
      <div className="loading-screen">
        <LoadingSpinner size="large" />
        <p>Loading Team Task Manager...</p>
      </div>
    );
  }

  // Render auth screen
  if (!user) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <div className="auth-header">
            <h1>Team Task Manager</h1>
            <p>Collaborate efficiently with your team</p>
          </div>
          
          <div className="auth-tabs">
            <button 
              className={`auth-tab ${authMode === 'login' ? 'active' : ''}`}
              onClick={() => setAuthMode('login')}
            >
              Login
            </button>
            <button 
              className={`auth-tab ${authMode === 'signup' ? 'active' : ''}`}
              onClick={() => setAuthMode('signup')}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuth} className="auth-form">
            {authMode === 'signup' && (
              <div className="form-group">
                <label htmlFor="displayName">Full Name</label>
                <input
                  type="text"
                  id="displayName"
                  name="displayName"
                  placeholder="Enter your full name"
                  required
                />
              </div>
            )}
            
            <div className="form-group">
              <label htmlFor="email">Email</label>
              <input
                type="email"
                id="email"
                name="email"
                placeholder="Enter your email"
                required
              />
            </div>
            
            <div className="form-group">
              <label htmlFor="password">Password</label>
              <input
                type="password"
                id="password"
                name="password"
                placeholder="Enter your password"
                minLength="6"
                required
              />
            </div>
            
            <Button 
              type="submit" 
              className="btn-primary btn-full"
              loading={authLoading}
            >
              {authMode === 'login' ? 'Login' : 'Create Account'}
            </Button>
          </form>

          <div className="auth-divider">
            <span>or</span>
          </div>

          <Button 
            onClick={handleGoogleSignIn}
            className="btn-google btn-full"
            loading={authLoading}
          >
            <svg width="18" height="18" viewBox="0 0 24 24">
              <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Continue with Google
          </Button>
        </div>
      </div>
    );
  }

  // Main app render
  return (
    <div className="app">
      {/* Notifications */}
      {notification && (
        <Notification
          message={notification.message}
          type={notification.type}
          onClose={() => setNotification(null)}
        />
      )}

      {/* Navbar */}
      <nav className="navbar">
        <div className="navbar-content">
          {/* Brand */}
          <div className="navbar-brand">
            <h1>Team Task Manager</h1>
          </div>

          {/* Team Actions */}
          <div className="navbar-section">
            <div className="navbar-actions">
              <Button 
                onClick={() => {
                  setShowCreateForm(!showCreateForm);
                  setShowJoinForm(false);
                }}
                className="btn-primary btn-small"
              >
                + Create
              </Button>
              <Button 
                onClick={() => {
                  setShowJoinForm(!showJoinForm);
                  setShowCreateForm(false);
                }}
                className="btn-secondary btn-small"
              >
                Join
              </Button>
            </div>
          </div>

          {/* Team Selector */}
          <div className="navbar-section">
            <select 
              value={selectedTeam?.id || ''} 
              onChange={(e) => {
                const team = teams.find(t => t.id === e.target.value);
                if (team) selectTeam(team);
              }}
              className="team-selector"
            >
              <option value="">Select Team</option>
              {teams.map(team => (
                <option key={team.id} value={team.id}>
                  {team.name} ({team.userRole})
                </option>
              ))}
            </select>
            
            {selectedTeam && selectedTeam.teamCode && (
              <div className="team-code-display">
                <span className="team-code-value">{selectedTeam.teamCode}</span>
                <Button
                  onClick={() => {
                    if (navigator.clipboard) {
                      navigator.clipboard.writeText(selectedTeam.teamCode);
                      showNotification('Team code copied!', 'success');
                    }
                  }}
                  className="btn-secondary btn-small"
                >
                  Copy
                </Button>
              </div>
            )}
          </div>

          {/* User Info */}
          <div className="navbar-section">
            <span className="user-name">{user.displayName || user.email}</span>
            <Button onClick={handleSignOut} className="btn-secondary btn-small">
              Sign Out
            </Button>
          </div>
        </div>

        {/* Create Team Form */}
        {showCreateForm && (
          <div className="navbar-form">
            <form onSubmit={handleCreateTeam} className="inline-form">
              <input
                type="text"
                name="teamName"
                placeholder="Team name"
                required
                maxLength="50"
              />
              <textarea
                name="description"
                placeholder="Description (optional)"
                maxLength="200"
                rows="1"
              />
              <Button 
                type="submit" 
                className="btn-primary btn-small"
                loading={loadingStates.createTeam}
              >
                Create
              </Button>
              <Button 
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="btn-secondary btn-small"
              >
                Cancel
              </Button>
            </form>
          </div>
        )}

        {/* Join Team Form */}
        {showJoinForm && (
          <div className="navbar-form">
            <form onSubmit={handleJoinTeam} className="inline-form">
              <input
                type="text"
                name="teamCode"
                placeholder="Team code"
                required
                maxLength="10"
                style={{ textTransform: 'uppercase' }}
              />
              <Button 
                type="submit" 
                className="btn-primary btn-small"
                loading={loadingStates.joinTeam}
              >
                Join
              </Button>
              <Button 
                type="button"
                onClick={() => setShowJoinForm(false)}
                className="btn-secondary btn-small"
              >
                Cancel
              </Button>
            </form>
          </div>
        )}
      </nav>

      <div className="main-layout">
        {/* Main Content */}
        <main className="main-content">
          {!selectedTeam ? (
            <div className="welcome-screen">
              <div className="welcome-content">
                <h2>Team Task Manager</h2>
                <p>Select a team from the navbar to start managing tasks.</p>
              </div>
            </div>
          ) : (
            <div className="team-workspace">
              {/* Task Creation Form - Compact */}
              <div className="task-form-section">
                <form onSubmit={handleCreateTask} className="task-form">
                  <input
                    type="text"
                    name="taskTitle"
                    placeholder="Task title"
                    required
                    maxLength="100"
                  />
                  <input
                    type="text"
                    name="taskDescription"
                    placeholder="Description (optional)"
                    maxLength="200"
                  />
                  <Button 
                    type="submit" 
                    className="btn-primary btn-small"
                    loading={loadingStates.createTask}
                  >
                    Add
                  </Button>
                </form>
              </div>

              {/* Tasks Grid - Compact */}
              <div className="tasks-section">
                {tasks.length === 0 && !loadingStates.tasks ? (
                  <div className="empty-state">
                    <p>No tasks yet</p>
                  </div>
                ) : (
                  <div className="tasks-grid">
                    {['todo', 'in-progress', 'completed'].map(status => (
                      <div key={status} className={`task-column task-column-${status}`}>
                        <h4 className="column-title">
                          {status === 'todo' ? 'To Do' : 
                           status === 'in-progress' ? 'Progress' : 'Done'}
                          <span className="task-count">
                            {tasks.filter(t => t.status === status).length}
                          </span>
                        </h4>
                        
                        <div className="task-list">
                          {tasks
                            .filter(task => task.status === status)
                            .map(task => (
                              <div key={task.id} className="task-card">
                                <div className="task-header">
                                  <h5>{task.title}</h5>
                                  <div className="task-actions">
                                    <select
                                      value={task.status}
                                      onChange={(e) => handleUpdateTask(task.id, { status: e.target.value })}
                                      disabled={loadingStates.updateTask}
                                    >
                                      <option value="todo">To Do</option>
                                      <option value="in-progress">Progress</option>
                                      <option value="completed">Done</option>
                                    </select>
                                    {(userRole === 'admin' || task.createdBy === user.uid) && (
                                      <Button
                                        onClick={() => handleDeleteTask(task.id)}
                                        className="btn-danger btn-tiny"
                                        loading={loadingStates.deleteTask}
                                      >
                                        ×
                                      </Button>
                                    )}
                                  </div>
                                </div>
                                
                                {task.description && (
                                  <p className="task-description">{task.description}</p>
                                )}
                              </div>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;