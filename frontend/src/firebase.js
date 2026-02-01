import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase Configuration - Using hardcoded values for immediate fix
const firebaseConfig = {
  apiKey: "AIzaSyDVFvd85suvkqp_IoD_xzUOIhfAil2g-Sk",
  authDomain: "team-task-manager-a77fe.firebaseapp.com",
  projectId: "team-task-manager-a77fe",
  storageBucket: "team-task-manager-a77fe.firebasestorage.app",
  messagingSenderId: "90665777648",
  appId: "1:90665777648:web:7f6fdd953bd226c9ac4535"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export default app;