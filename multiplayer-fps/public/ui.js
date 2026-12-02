// Simple UI wiring: menu + Join Game button -> startGame(username, lobby)

console.log('ui.js loaded');

document.addEventListener('DOMContentLoaded', () => {
  const menu = document.getElementById('menu');
  const joinBtn = document.getElementById('joinGameBtn');
  const usernameInput = document.getElementById('username');
  const lobbyInput = document.getElementById('lobby');

  if (!joinBtn || !usernameInput || !lobbyInput) {
    console.error('UI elements not found (menu / username / lobby / joinGameBtn).');
    return;
  }

  const handleJoin = () => {
    const username = usernameInput.value.trim() || `Player${Math.floor(Math.random() * 999)}`;
    const lobby = lobbyInput.value.trim() || 'default';

    console.log('Join button clicked', { username, lobby });

    // Hide the menu and show the game HUD
    if (menu) {
      menu.classList.remove('visible');
      menu.classList.add('hidden');
      console.log('Menu hidden');
    }

    // Show the HUD
    const hud = document.getElementById('hud');
    if (hud) {
      hud.classList.remove('hidden');
      hud.classList.add('visible');
      console.log('HUD shown');
    }

    if (typeof window.startGame === 'function') {
      window.startGame(username, lobby);
    } else {
      console.error('startGame(...) is not defined yet.');
    }
  };

  joinBtn.addEventListener('click', handleJoin);

  usernameInput.addEventListener('keyup', e => {
    if (e.key === 'Enter') handleJoin();
  });

  lobbyInput.addEventListener('keyup', e => {
    if (e.key === 'Enter') handleJoin();
  });

  // Show menu by default
  if (menu) {
    menu.classList.add('visible');
    menu.classList.remove('hidden');
  }
});
