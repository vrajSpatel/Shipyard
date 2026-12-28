import { createServer } from 'node:http';
import { Server } from 'socket.io';
import app from './app.js';
import config from './config.js';
import { migrate } from './db.js';
import events from './events.js';
import { startQueues } from './queue.js';

const server = createServer(app);
const io = new Server(server);

io.on('connection', (socket) => {
  socket.on('watch', (deploymentId, joined) => {
    socket.join(`deployment-${deploymentId}`);
    joined();
  });
  socket.on('unwatch', (deploymentId) => socket.leave(`deployment-${deploymentId}`));
});

events.on('log', (row) => io.to(`deployment-${row.deployment_id}`).emit('log', row));
events.on('deployment', (deployment) => io.emit('deployment', deployment));

await migrate();
await startQueues();
server.listen(config.port, () => console.log(`Shipyard is running on http://localhost:${config.port}`));
