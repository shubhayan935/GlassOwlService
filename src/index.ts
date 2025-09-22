import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';

const app = express();
const port = 3001;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Create storage directory
const storageDir = path.join(__dirname, '../storage');
if (!fs.existsSync(storageDir)) {
  fs.mkdirSync(storageDir, { recursive: true });
}

interface SessionChunk {
  sessionId: string;
  projectKey: string;
  idx: number;
  startTs: number;
  endTs: number;
  hasSnapshot: boolean;
  hash: string;
  prevHash?: string;
  designVersion: {
    dvf: string;
  };
  user?: {
    id: string;
  };
  events: any[];
}

// In-memory storage for demo purposes
const sessions = new Map<string, {
  sessionId: string;
  projectKey: string;
  dvf: string;
  userId?: string;
  chunks: SessionChunk[];
  startedAt: number;
  lastActivity: number;
}>();

// Ingest endpoint
app.post('/ingest', (req, res) => {
  try {
    const chunk: SessionChunk = req.body;
    const { sessionId, projectKey } = chunk;

    console.log(`Received chunk ${chunk.idx} for session ${sessionId}`);
    console.log(`Events: ${chunk.events.length}, Has snapshot: ${chunk.hasSnapshot}`);

    // Get or create session
    let session = sessions.get(sessionId);
    if (!session) {
      session = {
        sessionId,
        projectKey,
        dvf: chunk.designVersion.dvf,
        userId: chunk.user?.id,
        chunks: [],
        startedAt: Date.now(),
        lastActivity: Date.now(),
      };
      sessions.set(sessionId, session);
      console.log(`Created new session: ${sessionId}`);
    }

    // Add chunk to session
    session.chunks.push(chunk);
    session.lastActivity = Date.now();

    // Save to file system for persistence
    const sessionDir = path.join(storageDir, sessionId);
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }

    const chunkFile = path.join(sessionDir, `chunk_${chunk.idx.toString().padStart(5, '0')}.json`);
    fs.writeFileSync(chunkFile, JSON.stringify(chunk, null, 2));

    // Update session manifest
    const manifestFile = path.join(sessionDir, 'manifest.json');
    const manifest = {
      sessionId: session.sessionId,
      projectKey: session.projectKey,
      dvf: session.dvf,
      userId: session.userId,
      startedAt: session.startedAt,
      lastActivity: session.lastActivity,
      chunkCount: session.chunks.length,
      chunks: session.chunks.map(c => ({
        idx: c.idx,
        startTs: c.startTs,
        endTs: c.endTs,
        hasSnapshot: c.hasSnapshot,
        events: c.events.length,
      })),
    };
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));

    res.json({
      ok: true,
      sessionId,
      acceptedIdx: chunk.idx,
      message: `Chunk ${chunk.idx} stored successfully`,
    });

  } catch (error) {
    console.error('Error processing chunk:', error);
    res.status(500).json({
      ok: false,
      error: 'Failed to process chunk',
    });
  }
});

// Get sessions list
app.get('/sessions', (_req, res) => {
  const sessionList = Array.from(sessions.values()).map(session => ({
    sessionId: session.sessionId,
    projectKey: session.projectKey,
    dvf: session.dvf,
    userId: session.userId,
    startedAt: session.startedAt,
    lastActivity: session.lastActivity,
    chunkCount: session.chunks.length,
  }));

  res.json({
    sessions: sessionList,
    total: sessionList.length,
  });
});

// Get specific session data
app.get('/sessions/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  const session = sessions.get(sessionId);

  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  res.json({
    session: {
      sessionId: session.sessionId,
      projectKey: session.projectKey,
      dvf: session.dvf,
      userId: session.userId,
      startedAt: session.startedAt,
      lastActivity: session.lastActivity,
      chunks: session.chunks,
    },
  });
});

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: Date.now(),
    sessionsCount: sessions.size,
  });
});

app.listen(port, () => {
  console.log(`GlassOwl service running on http://localhost:${port}`);
  console.log(`Storage directory: ${storageDir}`);
});

export default app;