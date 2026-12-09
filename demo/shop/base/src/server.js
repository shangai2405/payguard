// Demo shop used to show PayGuard. Not production code.
const express = require('express');

const app = express();
app.use(express.json());

app.get('/health', (req, res) => res.json({ ok: true }));

module.exports = app;

if (require.main === module) {
  app.listen(process.env.PORT || 3000);
}
