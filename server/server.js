const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const reservasRoutes = require('./routes/reservas');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Arquivos estáticos (frontend)
app.use(express.static(path.join(__dirname, '..', 'FINAL', 'RESERVA')));

// Rotas da API
app.use('/api/reservas', reservasRoutes);
app.use('/api/admin', adminRoutes);

// Rota principal → index.html
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'FINAL', 'RESERVA', 'definitivo1.html'));
});

// Iniciar servidor
app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
