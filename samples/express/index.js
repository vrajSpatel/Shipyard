const express = require('express');

const app = express();
const version = 'v1';

app.get('/', (req, res) => res.send(`Hello from Express ${version}\n`));
app.get('/health', (req, res) => res.send('ok'));

app.listen(process.env.PORT || 3000, () => console.log(`Express ${version} is listening`));
