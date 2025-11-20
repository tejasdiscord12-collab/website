# Firebase Setup Instructions

## Prerequisites
1. Create a Firebase project at https://console.firebase.google.com/
2. Enable Firestore Database in your Firebase project

## Setup Steps

### 1. Get Firebase Service Account Credentials
1. Go to Firebase Console → Project Settings → Service Accounts
2. Click "Generate new private key"
3. Save the JSON file securely

### 2. Configure Environment Variables
Update your `.env` file with your Firebase credentials:
```
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_PRIVATE_KEY\n-----END PRIVATE KEY-----\n"
FIREBASE_CLIENT_EMAIL=your-client-email@your-project.iam.gserviceaccount.com
```

### 3. Install Firebase CLI (if not already installed)
```bash
npm install -g firebase-tools
```

### 4. Login to Firebase
```bash
firebase login
```

### 5. Initialize Firebase in your project
```bash
firebase init
```
- Select Firestore Database and Emulators
- Choose your Firebase project
- Accept default settings

### 6. Start Firebase Emulators (for local development)
```bash
npm run firebase:emulators
```

### 7. Start your application
```bash
# In one terminal, start the backend server
npm run dev:server

# In another terminal, start the frontend
npm run dev
```

## Testing with Firebase Emulators
During development, the app will use Firebase Emulators for local testing without affecting your production Firebase project.

## Production Deployment
When deploying to production, ensure your environment variables are properly set in your hosting environment.