import path from 'node:path';
import express from 'express';
import routes from './routes.js';
import webhook from './webhook.js';

const dashboard = path.resolve(import.meta.dirname, '../../dashboard/dist');

const app = express();
app.use('/webhooks', webhook);
app.use('/api', routes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use(express.static(dashboard));
app.get('/{*path}', (req, res) => res.sendFile(path.join(dashboard, 'index.html')));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
});

export default app;
