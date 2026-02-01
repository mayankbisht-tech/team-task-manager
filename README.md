# Team Task Manager

A backend-heavy SaaS application for team collaboration and task management built with Firebase and React.

## Features

- 🔐 **Secure Authentication**: Google OAuth + Email/Password with automatic profile creation
- 👥 **Team Management**: Role-based permissions (Admin/Member) with secure access control
- 📧 **Email Invitations**: Cloud Function-powered invitation system with secure tokens
- ✅ **Task Management**: Full CRUD operations with role-based permissions
- 🛡️ **Multi-layer Security**: Firestore rules, Cloud Function validation, and frontend guards
- ⚡ **Real-time Updates**: Firebase Firestore for instant data synchronization

## Tech Stack

### Backend
- **Firebase Auth**: Authentication service
- **Firestore**: NoSQL database with security rules
- **Cloud Functions**: Serverless backend logic (Node.js)
- **Nodemailer**: Email service for invitations

### Frontend
- **React**: User interface library
- **React Router**: Client-side routing
- **Axios**: HTTP client for API calls
- **Firebase SDK**: Client-side Firebase integration

## Project Structure

```
team-task-manager/
├── functions/                 # Firebase Cloud Functions
│   ├── src/
│   │   ├── auth/             # Authentication services
│   │   ├── teams/            # Team management
│   │   ├── invitations/      # Email invitation system
│   │   ├── tasks/            # Task management
│   │   └── utils/            # Shared utilities
│   ├── index.js              # Main functions entry point
│   └── package.json
├── frontend/                 # React frontend
│   ├── src/
│   │   ├── components/       # Reusable components
│   │   ├── contexts/         # React contexts
│   │   ├── pages/            # Page components
│   │   └── services/         # API and Firebase services
│   └── package.json
├── firestore.rules           # Database security rules
├── firestore.indexes.json    # Database indexes
├── firebase.json             # Firebase configuration
└── package.json              # Root package.json
```

## Setup Instructions

### Prerequisites

1. **Node.js** (v18 or higher)
2. **Firebase CLI**
   ```bash
   npm install -g firebase-tools
   ```

### Installation

1. **Clone and setup the project**
   ```bash
   git clone <repository-url>
   cd team-task-manager
   npm install
   ```

2. **Install function dependencies**
   ```bash
   cd functions
   npm install
   cd ..
   ```

3. **Install frontend dependencies**
   ```bash
   cd frontend
   npm install
   cd ..
   ```

4. **Firebase Setup**
   ```bash
   # Login to Firebase
   firebase login
   
   # Initialize Firebase project (if not already done)
   firebase init
   ```

5. **Configure Firebase**
   - Create a new Firebase project in the [Firebase Console](https://console.firebase.google.com)
   - Enable Authentication (Email/Password and Google)
   - Enable Firestore Database
   - Update `frontend/src/services/firebase.js` with your Firebase config

### Development

1. **Start Firebase Emulators**
   ```bash
   firebase emulators:start
   ```
   This starts:
   - Functions emulator (port 5001)
   - Firestore emulator (port 8080)
   - Auth emulator (port 9099)
   - Hosting emulator (port 5000)
   - Emulator UI (port 4000)

2. **Start React Development Server** (in a new terminal)
   ```bash
   cd frontend
   npm start
   ```
   React app runs on http://localhost:3000

3. **Access the application**
   - Frontend: http://localhost:3000
   - Emulator UI: http://localhost:4000
   - Functions: http://localhost:5001

### Testing

1. **Test Cloud Functions**
   ```bash
   cd functions
   npm test
   ```

2. **Test Frontend**
   ```bash
   cd frontend
   npm test
   ```

3. **Manual Testing**
   - Use the Firebase Emulator UI to inspect data
   - Test authentication flows
   - Create teams and invite members
   - Test task management features

### Deployment

1. **Deploy to Firebase**
   ```bash
   # Deploy everything
   firebase deploy
   
   # Deploy only functions
   firebase deploy --only functions
   
   # Deploy only hosting
   firebase deploy --only hosting
   ```

2. **Environment Variables**
   For production email service, set environment variables:
   ```bash
   firebase functions:config:set email.user="your-email@gmail.com"
   firebase functions:config:set email.pass="your-app-password"
   ```

## API Endpoints

### Authentication
- `POST /onUserCreate` - Triggered on user creation
- `GET /getUserProfile` - Get user profile
- `POST /updateLastLogin` - Update last login timestamp

### Teams
- `POST /createTeam` - Create new team
- `GET /getTeams` - Get user's teams
- `GET /getTeamDetails` - Get team details

### Invitations
- `POST /sendInvite` - Send team invitation
- `POST /acceptInvite` - Accept invitation
- `GET /getInviteDetails` - Get invitation details

### Tasks
- `POST /createTask` - Create new task
- `GET /getTasks` - Get team tasks
- `PUT /updateTask` - Update task
- `DELETE /deleteTask` - Delete task (admin only)
- `GET /getTaskDetails` - Get task details

## Security Features

### Firestore Security Rules
- Users can only access their own profiles
- Team access restricted to members only
- Role-based permissions enforced at database level
- Admin-only operations protected

### Cloud Function Security
- JWT token validation on all requests
- Input validation and sanitization
- Role-based authorization checks
- Secure invitation token generation

### Frontend Security
- Protected routes requiring authentication
- Role-based UI controls
- Secure API communication with auth tokens

## Database Schema

### Collections

**users/{userId}**
```javascript
{
  name: string,
  email: string,
  createdAt: timestamp,
  lastLoginAt: timestamp
}
```

**teams/{teamId}**
```javascript
{
  name: string,
  description: string,
  createdBy: userId,
  createdAt: timestamp,
  memberCount: number
}
```

**teams/{teamId}/members/{userId}**
```javascript
{
  role: "admin" | "member",
  joinedAt: timestamp,
  invitedBy: userId (optional)
}
```

**teams/{teamId}/tasks/{taskId}**
```javascript
{
  title: string,
  description: string,
  status: "todo" | "in_progress" | "completed",
  assignedTo: userId (optional),
  createdBy: userId,
  createdAt: timestamp,
  updatedAt: timestamp,
  dueDate: timestamp (optional)
}
```

**invitations/{inviteId}**
```javascript
{
  teamId: string,
  email: string,
  role: "admin" | "member",
  token: string (hashed),
  expiresAt: timestamp,
  status: "pending" | "accepted" | "expired",
  createdBy: userId,
  createdAt: timestamp
}
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## License

This project is licensed under the MIT License.

## Support

For support and questions, please open an issue in the repository.