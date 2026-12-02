const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3001;

// In-memory game state
const players = {}; // key: socket.id -> player
const lobbies = {}; // key: lobbyName -> Set<socket.id>

function getLobbySet(lobby) {
  if (!lobbies[lobby]) {
    lobbies[lobby] = new Set();
  }
  return lobbies[lobby];
}

function randomSpawn() {
  const spots = [
    { x: 0, y: 1.6, z: 0 },
    { x: 10, y: 1.6, z: 10 },
    { x: -10, y: 1.6, z: -10 },
    { x: 12, y: 1.6, z: -8 },
    { x: -12, y: 1.6, z: 8 }
  ];
  return spots[Math.floor(Math.random() * spots.length)];
}

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

io.on('connection', socket => {
  console.log('Client connected', socket.id);

  const WEAPON_DAMAGE = {
    rifle: 25,
    sniper: 70,
    pistol: 20
  };

  socket.on('joinGame', data => {
    const username = (data && data.username ? data.username : 'Player').toString().slice(0, 18);
    const lobby = (data && data.lobby ? data.lobby : 'default').toString().toLowerCase();

    const lobbySet = getLobbySet(lobby);
    lobbySet.add(socket.id);
    socket.join(lobby);

    const spawn = randomSpawn();

    const player = {
      id: socket.id,
      username,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      rotation: 0,
      health: 100,
      score: 0,
      lobby
    };

    players[socket.id] = player;

    const others = Array.from(lobbySet)
      .filter(id => id !== socket.id)
      .map(id => players[id])
      .filter(Boolean);

    socket.emit('currentPlayers', { me: player, others });
    socket.to(lobby).emit('playerJoined', player);

    console.log(username + ' joined lobby ' + lobby);
  });

  socket.on('playerMove', data => {
    const player = players[socket.id];
    if (!player || !data) return;

    player.x = data.x;
    player.y = data.y;
    player.z = data.z;
    player.rotation = data.rotation;

    socket.to(player.lobby).emit('playerMoved', {
      id: player.id,
      x: player.x,
      y: player.y,
      z: player.z,
      rotation: player.rotation
    });
  });

  socket.on('playerShot', data => {
    const shooter = players[socket.id];
    if (!shooter || !data || !data.targetId) return;

    const target = players[data.targetId];
    if (!target || target.lobby !== shooter.lobby) return;

    const weaponKey = data.weaponKey || 'rifle';
    const damage = WEAPON_DAMAGE[weaponKey] || 25;
    target.health = Math.max(0, target.health - damage);

    io.to(shooter.lobby).emit('playerHit', {
      shooterId: shooter.id,
      targetId: target.id,
      newHealth: target.health,
      weaponKey
    });

    if (target.health === 0) {
      shooter.score += 1;

      io.to(shooter.lobby).emit('playerDied', {
        shooterId: shooter.id,
        targetId: target.id,
        shooterScore: shooter.score
      });

      setTimeout(() => {
        if (!players[target.id]) return;
        const spawn = randomSpawn();
        target.x = spawn.x;
        target.y = spawn.y;
        target.z = spawn.z;
        target.health = 100;

        io.to(target.id).emit('respawn', {
          x: target.x,
          y: target.y,
          z: target.z,
          health: target.health
        });

        io.to(target.lobby).emit('playerMoved', {
          id: target.id,
          x: target.x,
          y: target.y,
          z: target.z,
          rotation: target.rotation
        });
      }, 3000);
    }
  });

  socket.on('disconnect', () => {
    const player = players[socket.id];
    if (player) {
      const lobbySet = getLobbySet(player.lobby);
      lobbySet.delete(socket.id);
      if (lobbySet.size === 0) {
        delete lobbies[player.lobby];
      }
      delete players[socket.id];

      socket.to(player.lobby).emit('playerDisconnected', { id: socket.id });
    }
    console.log('Client disconnected', socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});

