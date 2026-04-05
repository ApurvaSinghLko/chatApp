const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(express.static('public'));

const server = http.createServer(app);
const io = new Server(server);

const MONGODB_URI = process.env.MONGODB_URI;
const PORT = process.env.PORT || 5500;

if (!MONGODB_URI) {
  console.error('Error: MONGODB_URI is not set in environment variables');
  process.exit(1);
}

app.get('/', (req, res) => {
  res.sendFile(__dirname + '/public/index.html');
});

app.get('/config', (req, res) => {
  res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID
  });
});

app.get('/room-history', async (req, res) => {
  const userId = req.query.userId;
  if (!userId) return res.status(400).json({ error: 'userId is required' });

  const rooms = await mongoose.connection
    .collection('roomhistory')
    .find({ userId })
    .project({ _id: 0, roomName: 1 })
    .sort({ lastJoinedAt: -1 })
    .toArray();

  const roomNames = [...new Set(rooms.map((room) => room.roomName))];
  res.json(roomNames);
});

app.delete('/room-history', async (req, res) => {
  const userId = req.query.userId;
  const roomName = req.query.roomName;

  if (!userId || !roomName) {
    return res.status(400).json({ error: 'userId and roomName are required' });
  }

  if (roomName === 'Global') {
    return res.status(403).json({ error: 'Global cannot be removed from history' });
  }

  await mongoose.connection.collection('roomhistory').deleteOne({ userId, roomName });
  res.json({ success: true });
});

app.get('/room-messages', async (req, res) => {
  try {
    const room = req.query.room;
    if (!room) return res.status(400).json({ error: 'room is required' });

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);

    const docs = await mongoose.connection
      .collection('messages')
      .find({ room })
      .sort({ timestamp: -1 })
      .limit(limit)
      .project({ _id: 0, room: 1, user: 1, userId: 1, text: 1, timestamp: 1 })
      .toArray();

    docs.reverse();
    res.json(docs);
  } catch (err) {
    console.error('room-messages:', err);
    res.status(500).json({ error: 'Failed to load messages' });
  }
});

mongoose.connect(MONGODB_URI)
  .then(() => console.log('MongoDB Atlas connected'))
  .catch((err) => console.error('MongoDB connection error:', err));

mongoose.connection.on('connected', async () => {
  try {
    await mongoose.connection.collection('messages').createIndex(
      { timestamp: 1 },
      { expireAfterSeconds: 259200 }
    );
    console.log('TTL index created for messages collection');
  } catch (error) {
    console.error('Error creating TTL index:', error);
  }
});

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('join_room', async (data) => {
        const { roomName, userId, userName } = typeof data === 'object' ? data : { roomName: data };
        const prev = socket.data.chatRoom;
        if (prev && prev !== roomName) {
            socket.leave(prev);
        }
        socket.data.chatRoom = roomName;
        socket.join(roomName);
        console.log(`User ${socket.id} joined room: ${roomName}`);

        if (userId) {
            await mongoose.connection.collection('roomhistory').updateOne(
                { userId, roomName },
                { $set: { userId, userName, roomName, lastJoinedAt: new Date() } },
                { upsert: true }
            );
        }
    });

    socket.on('send_message', async (data) => {
        const { room, user, userId: senderId, text } = data;

        await mongoose.connection.collection('messages').insertOne({
            room: room,
            user: user,
            userId: senderId,
            text: text,
            timestamp: new Date()
        });

        io.to(room).emit('receive_message', data);
        socket.to(room).emit('user_stop_typing', { user, userId: senderId });
    });

    socket.on('typing', ({ room, user, userId: senderId }) => {
        if (!room || !user || !senderId) return;
        socket.to(room).emit('user_typing', { user, userId: senderId });
    });
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
