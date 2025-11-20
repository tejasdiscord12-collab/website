import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import { db } from './src/firebase.js';
import admin from 'firebase-admin';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

// Initialize Firebase Admin SDK
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    }),
  });
}

app.use(cors());
// For normal JSON endpoints
app.use(express.json());

// Helper function to generate unique IDs
const generateId = () => Math.floor(Math.random() * 1000000) + 1;

// Helper function to generate unique IDs for messages
const generateMessageId = () => Math.floor(Math.random() * 1000000) + 1;

// Helper function to get current timestamp
const getCurrentTimestamp = () => new Date().toISOString();

// Helper function to validate admin token (in a real app, you'd use JWT)
const validateAdmin = (req, res, next) => {
  const token = req.headers.authorization;
  if (!token || token !== 'admin-secret-token') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

// User registration endpoint
app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password, idToken } = req.body;
    
    // Verify the Firebase ID token
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const uid = decodedToken.uid;
    
    // Check if user already exists
    const usersRef = db.collection('users');
    const snapshot = await usersRef.where('email', '==', email).get();
    
    if (!snapshot.empty) {
      return res.status(400).json({ error: 'User already exists' });
    }
    
    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // Insert new user
    const newUser = {
      firebaseUid: uid,
      name,
      email,
      password_hash: hashedPassword,
      created_at: new Date()
    };
    
    const userRef = await usersRef.add(newUser);
    
    res.status(201).json({
      success: true,
      user: {
        id: userRef.id,
        name,
        email,
        plan: 'Free',
        status: 'active'
      },
      token: idToken
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// User login endpoint
app.post('/api/login', async (req, res) => {
  try {
    const { email, password, idToken } = req.body;
    
    // Verify the Firebase ID token
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const uid = decodedToken.uid;
    
    // Find user
    const usersRef = db.collection('users');
    const snapshot = await usersRef.where('email', '==', email).get();
    
    if (snapshot.empty) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }
    
    const userDoc = snapshot.docs[0];
    const user = { id: userDoc.id, ...userDoc.data() };
    
    // Check password
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }
    
    res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        plan: 'Free',
        status: 'active'
      },
      token: idToken
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all users (admin only)
app.get('/api/admin/users', validateAdmin, async (req, res) => {
  try {
    const usersRef = db.collection('users');
    const snapshot = await usersRef.get();
    
    const users = [];
    snapshot.forEach(doc => {
      const userData = doc.data();
      users.push({
        id: doc.id,
        name: userData.name,
        email: userData.email,
        created_at: userData.created_at,
        plan: 'Free',
        status: 'active',
        servers: 0
      });
    });
    
    res.json(users);
  } catch (err) {
    console.error('Get users error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update user (admin only)
app.put('/api/admin/users/:id', validateAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, plan, status } = req.body;
    
    const userRef = db.collection('users').doc(id);
    const userDoc = await userRef.get();
    
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    const updateData = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email;
    
    await userRef.update(updateData);
    
    res.json({ success: true, message: 'User updated successfully' });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete user (admin only)
app.delete('/api/admin/users/:id', validateAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    const userRef = db.collection('users').doc(id);
    const userDoc = await userRef.get();
    
    if (!userDoc.exists) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    await userRef.delete();
    
    res.json({ success: true, message: 'User deleted successfully' });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Add payment record endpoint
app.post('/api/payment/record', async (req, res) => {
  try {
    const { userId, plan, amount, transactionId } = req.body;
    
    // Validate request
    if (!userId || !plan || !amount || !transactionId) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    
    // Check if user already has a pending payment
    const paymentsRef = db.collection('payments');
    const pendingSnapshot = await paymentsRef
      .where('userId', '==', userId)
      .where('status', '==', 'pending')
      .get();
    
    if (!pendingSnapshot.empty) {
      return res.status(400).json({ 
        error: 'You already have a pending payment. Please wait for admin confirmation or rejection.' 
      });
    }
    
    // Create payment record with pending status by default
    const paymentRecord = {
      userId,
      plan,
      amount,
      transactionId,
      timestamp: getCurrentTimestamp(),
      status: 'pending',
      hiddenFromUser: false
    };
    
    // Store payment record
    const paymentRef = await paymentsRef.add(paymentRecord);
    
    res.json({ success: true, paymentRecord: { id: paymentRef.id, ...paymentRecord } });
  } catch (err) {
    console.error('Payment record error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update payment status endpoint (for admin use)
app.put('/api/payment/status/:paymentId', async (req, res) => {
  try {
    const { paymentId } = req.params;
    const { status } = req.body;
    
    // Validate request
    if (!status || !['pending', 'confirmed', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status. Must be pending, confirmed, or rejected.' });
    }
    
    // Find payment record
    const paymentRef = db.collection('payments').doc(paymentId);
    const paymentDoc = await paymentRef.get();
    
    if (!paymentDoc.exists) {
      return res.status(404).json({ error: 'Payment record not found' });
    }
    
    // Update status
    await paymentRef.update({ status });
    
    const updatedPayment = { id: paymentId, ...paymentDoc.data(), status };
    res.json({ success: true, paymentRecord: updatedPayment });
  } catch (err) {
    console.error('Update payment status error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Close chat endpoint (for admin use)
app.put('/api/messages/chat/:paymentId/close', async (req, res) => {
  try {
    const { paymentId } = req.params;
    
    // Validate payment ID
    if (!paymentId) {
      return res.status(400).json({ error: 'Payment ID is required' });
    }
    
    // Find messages for this payment and mark as closed
    const messagesRef = db.collection('messages');
    const paymentMessagesSnapshot = await messagesRef
      .where('paymentId', '==', paymentId)
      .get();
    
    const batch = db.batch();
    paymentMessagesSnapshot.forEach(doc => {
      batch.update(doc.ref, { chatClosed: true });
    });
    
    await batch.commit();
    
    res.json({ success: true, message: 'Chat closed successfully' });
  } catch (err) {
    console.error('Close chat error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Hide payment from user (for admin use)
app.put('/api/payment/:paymentId/hide', async (req, res) => {
  try {
    const { paymentId } = req.params;
    
    // Validate payment ID
    if (!paymentId) {
      return res.status(400).json({ error: 'Payment ID is required' });
    }
    
    // Find payment record
    const paymentRef = db.collection('payments').doc(paymentId);
    const paymentDoc = await paymentRef.get();
    
    if (!paymentDoc.exists) {
      return res.status(404).json({ error: 'Payment record not found' });
    }
    
    // Mark payment as hidden from user
    await paymentRef.update({ hiddenFromUser: true });
    
    res.json({ success: true, message: 'Payment hidden from user successfully' });
  } catch (err) {
    console.error('Hide payment error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get user payment history endpoint (updated to exclude hidden payments)
app.get('/api/payment/history/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    // Validate user ID
    if (!userId) {
      return res.status(400).json({ error: 'User ID is required' });
    }
    
    // Filter payment records for this user, excluding hidden payments
    const paymentsRef = db.collection('payments');
    const userPaymentsSnapshot = await paymentsRef
      .where('userId', '==', userId)
      .where('hiddenFromUser', '==', false)
      .get();
    
    const userPayments = [];
    userPaymentsSnapshot.forEach(doc => {
      userPayments.push({ id: doc.id, ...doc.data() });
    });
    
    res.json({ success: true, payments: userPayments });
  } catch (err) {
    console.error('Get payment history error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all payment records endpoint (for admin use)
app.get('/api/payment/history', async (req, res) => {
  try {
    const paymentsRef = db.collection('payments');
    const snapshot = await paymentsRef.get();
    
    const payments = [];
    snapshot.forEach(doc => {
      payments.push({ id: doc.id, ...doc.data() });
    });
    
    res.json({ success: true, payments });
  } catch (err) {
    console.error('Get all payments error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Send message endpoint
app.post('/api/messages', async (req, res) => {
  try {
    const { userId, paymentId, message, userType } = req.body;
    
    // Validate request
    if (!userId || !message || !userType) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    
    // Create message
    const newMessage = {
      userId,
      paymentId: paymentId || null,
      message,
      userType, // 'user' or 'admin'
      timestamp: getCurrentTimestamp(),
      read: false,
      chatClosed: false
    };
    
    // Store message
    const messagesRef = db.collection('messages');
    const messageRef = await messagesRef.add(newMessage);
    
    res.json({ success: true, message: { id: messageRef.id, ...newMessage } });
  } catch (err) {
    console.error('Send message error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get messages for a payment endpoint (updated to exclude closed chats for users)
app.get('/api/messages/payment/:paymentId', async (req, res) => {
  try {
    const { paymentId } = req.params;
    const userType = req.headers['user-type'] || 'user';
    
    // Validate payment ID
    if (!paymentId) {
      return res.status(400).json({ error: 'Payment ID is required' });
    }
    
    // Filter messages for this payment
    const messagesRef = db.collection('messages');
    const paymentMessagesSnapshot = await messagesRef
      .where('paymentId', '==', paymentId)
      .get();
    
    const paymentMessages = [];
    paymentMessagesSnapshot.forEach(doc => {
      paymentMessages.push({ id: doc.id, ...doc.data() });
    });
    
    // For users, exclude messages if chat is closed
    if (userType === 'user') {
      const hasClosedChat = paymentMessages.some(msg => msg.chatClosed);
      if (hasClosedChat) {
        return res.json({ success: true, messages: [], chatClosed: true });
      }
    }
    
    // Mark messages as read for the requesting user type
    const batch = db.batch();
    paymentMessages.forEach(msg => {
      if (msg.userType !== userType) {
        const messageRef = messagesRef.doc(msg.id);
        batch.update(messageRef, { read: true });
      }
    });
    
    await batch.commit();
    
    res.json({ success: true, messages: paymentMessages, chatClosed: false });
  } catch (err) {
    console.error('Get messages error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get all messages endpoint (for admin use)
app.get('/api/messages', async (req, res) => {
  try {
    const messagesRef = db.collection('messages');
    const snapshot = await messagesRef.get();
    
    const messages = [];
    snapshot.forEach(doc => {
      messages.push({ id: doc.id, ...doc.data() });
    });
    
    res.json({ success: true, messages });
  } catch (err) {
    console.error('Get all messages error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update message read status endpoint
app.put('/api/messages/:messageId/read', async (req, res) => {
  try {
    const { messageId } = req.params;
    
    // Find message
    const messageRef = db.collection('messages').doc(messageId);
    const messageDoc = await messageRef.get();
    
    if (!messageDoc.exists) {
      return res.status(404).json({ error: 'Message not found' });
    }
    
    // Update read status
    await messageRef.update({ read: true });
    
    const updatedMessage = { id: messageId, ...messageDoc.data(), read: true };
    res.json({ success: true, message: updatedMessage });
  } catch (err) {
    console.error('Update message read status error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on ${PORT}`);
});