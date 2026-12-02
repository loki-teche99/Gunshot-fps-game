// Multiplayer FPS client using Three.js and Socket.IO
// Professional FPS controls similar to Counter-Strike

console.log('game.js loaded');

// Socket.IO instance will be created lazily to avoid TDZ / init ordering issues.
let socket = null;

// Three.js core
let scene, camera, renderer, controls;
let clock;

// FPS Control System
let pointerLocked = false;
let mouseSensitivity = 0.002;
let pitch = 0; // Vertical rotation (up/down)
let yaw = 0;   // Horizontal rotation (left/right)

  // Player physics and movement
const playerBody = {
  position: new THREE.Vector3(0, 1.8, 0), // Start at eye level, center of arena
  velocity: new THREE.Vector3(0, 0, 0),
  isOnGround: false,
  height: 1.8,
  radius: 0.35
};

const moveState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  jump: false,
  sprint: false
};

// Movement constants - optimized for better feel
const MOVE_SPEED = 6.0;        // m/s - slightly faster walking
const SPRINT_SPEED = 10.0;      // m/s - faster sprint
const JUMP_FORCE = 9.0;        // m/s - slightly higher jump
const GRAVITY = 18.0;          // m/s² - slightly reduced for better feel
const FRICTION = 8.0;          // friction coefficient - more responsive stopping
const AIR_CONTROL = 0.4;       // air movement multiplier - better air control

// Local player state
let localPlayer = null; // { id, username, position: THREE.Vector3, rotationY, health, score, lobby }

// Raycasting for shooting
const raycaster = new THREE.Raycaster();

// Networking timing
let lastMoveSend = 0;
const MOVE_SEND_RATE = 1 / 30; // seconds

// UI elements
const canvas = document.getElementById('game-canvas');
const hud = document.getElementById('hud');
const healthBarFill = document.getElementById('health-bar-fill');
const healthText = document.getElementById('health-text');
const scoreboardList = document.getElementById('scoreboard-list');
const killFeed = document.getElementById('kill-feed');
const hitMarker = document.getElementById('hit-marker');
let ammoText = document.getElementById('ammo-text');
let weaponName = document.getElementById('weapon-name');
let ammoContainer = document.getElementById('ammo-container');
let reloadIndicator = document.getElementById('reload-indicator');
let crosshair = document.getElementById('crosshair');
const weaponSlots = document.querySelectorAll('.weapon-slot');

// Remote players storage
const remotePlayers = new Map();

// Declare globally for visibility
let weaponHolder;

// Weapons
const WEAPONS = {
  rifle: {
    name: 'Rifle',
    damage: 25,
    fireRate: 0.12,
    spread: 0.015,
    recoil: 0.03,
    maxAmmo: 30,
    reloadTime: 1.6,
    gunModel: 'rifle'
  },
  sniper: {
    name: 'Sniper',
    damage: 70,
    fireRate: 1.0,
    spread: 0.002,
    recoil: 0.06,
    maxAmmo: 5,
    reloadTime: 2.4,
    gunModel: 'sniper'
  },
  pistol: {
    name: 'Pistol',
    damage: 20,
    fireRate: 0.35,
    spread: 0.01,
    recoil: 0.02,
    maxAmmo: 12,
    reloadTime: 1.2,
    gunModel: 'pistol'
  }
};

let currentWeaponKey = 'rifle';
let currentAmmo = WEAPONS[currentWeaponKey].maxAmmo;
let lastShotTime = 0;
let reloading = false;

// Visual FX
let muzzleLight = null;
let muzzleMesh = null;
const fxObjects = []; // { obj: THREE.Object3D, ttl: number }
let viewGun = null;
let gunBobT = 0;
let recoilKick = 0;
let weaponModels = {}; // Store different gun models

// Map collision (simple AABB list)
const colliders = []; // Array<THREE.Box3>

// Ensure socket is created and networking handlers are wired
function ensureSocket() {
  if (!socket) {
    if (typeof io === 'undefined') {
      console.error('Socket.IO client (io) is not defined. Check script order.');
      return false;
    }
    socket = io();
    console.log('Socket created', socket ? 'OK' : 'FAILED');
    initNetworking();
  }
  return !!socket;
}

// Start game from ui.js
function startGame(username, lobby) {
  console.log('=== STARTING GAME ===');
  console.log('Username:', username);
  console.log('Lobby:', lobby);
  
  // Wait for DOM to be ready before starting
  if (document.readyState !== 'complete') {
    console.log('DOM not ready, waiting...');
    window.addEventListener('load', () => {
      console.log('DOM loaded, starting game...');
      startGameInternal(username, lobby);
    });
  } else {
    console.log('DOM ready, starting game immediately...');
    startGameInternal(username, lobby);
  }
}

function updateAmmoUI() {
  console.log('🔫 updateAmmoUI called');
  console.log('ammoText exists:', !!ammoText);
  console.log('weaponName exists:', !!weaponName);
  console.log('ammoContainer exists:', !!ammoContainer);
  
  if (!ammoText || !weaponName || !ammoContainer) {
    console.log('❌ Ammo UI elements not found, skipping update');
    return;
  }
  
  const weapon = WEAPONS[currentWeaponKey];
  console.log(`🔫 Updating ammo UI: ${currentAmmo}/${weapon.maxAmmo} for ${weapon.name}`);
  
  weaponName.textContent = weapon.name.toUpperCase();
  ammoText.textContent = `${currentAmmo} / ${weapon.maxAmmo}`;
  
  // Update ammo container state
  ammoContainer.classList.remove('reloading', 'low-ammo');
  
  if (reloading) {
    ammoContainer.classList.add('reloading');
    reloadIndicator.classList.add('active');
  } else {
    reloadIndicator.classList.remove('active');
  }
  
  if (currentAmmo <= weapon.maxAmmo * 0.2 && currentAmmo > 0) {
    ammoContainer.classList.add('low-ammo');
  }
  
  // Update crosshair based on weapon
  crosshair.classList.remove('sniper', 'pistol');
  if (currentWeaponKey === 'sniper') {
    crosshair.classList.add('sniper');
  } else if (currentWeaponKey === 'pistol') {
    crosshair.classList.add('pistol');
  }
}

// Re-check UI elements in case they weren't found initially
function recheckUIElements() {
  console.log('🔍 Re-checking UI elements...');
  
  // Re-find all UI elements
  ammoText = document.getElementById('ammo-text');
  weaponName = document.getElementById('weapon-name');
  ammoContainer = document.getElementById('ammo-container');
  reloadIndicator = document.getElementById('reload-indicator');
  crosshair = document.getElementById('crosshair');
  
  console.log('ammoText found:', !!ammoText);
  console.log('weaponName found:', !!weaponName);
  console.log('ammoContainer found:', !!ammoContainer);
  console.log('reloadIndicator found:', !!reloadIndicator);
  console.log('crosshair found:', !!crosshair);
  
  // Update UI immediately if elements are found
  if (ammoText && weaponName && ammoContainer) {
    console.log('✅ All ammo UI elements found, updating now');
    updateAmmoUI();
  }
}

function startGameInternal(username, lobby) {
  try {
    // Initialize local player
    localPlayer = {
      id: null,
      username: username,
      position: playerBody.position.clone(),
      rotationY: 0,
      health: 100,
      score: 0,
      lobby: lobby
    };
    console.log('Local player initialized');
    
    // Initialize Three.js in correct order
    console.log('Step 1: Initializing Three.js...');
    initThree();
    
    console.log('Step 2: Initializing Input...');
    initInput();
    
    // Re-check UI elements after input initialization
    console.log('Step 2.5: Re-checking UI elements...');
    recheckUIElements();
    
    console.log('Step 3: Initializing Networking...');
    initNetworking();
    
    // CRITICAL: Only create weapon AFTER camera is ready
    console.log('Step 4: Creating first person gun...');
    try {
      createFirstPersonGun();
      console.log('✅ createFirstPersonGun completed successfully');
    } catch (e) {
      console.error("Weapon system failed but game will continue:", e);
    }
    console.log('Step 5: Starting animation loop...');
    if (typeof animate === 'function') {
      animate();
    } else {
      console.error('❌ Animate function not available, starting basic render loop');
      // Fallback: start a basic render loop with essential systems
      function basicAnimate() {
        requestAnimationFrame(basicAnimate);
        
        const deltaTime = clock ? clock.getDelta() : 0.016;
        
        // Essential: Update player physics and movement
        try {
          if (typeof updatePlayerPhysics === 'function') {
            updatePlayerPhysics(deltaTime);
          }
        } catch (e) {
          // Silently continue if physics fails
        }
        
        // Essential: Send movement to server
        try {
          if (typeof sendMovement === 'function') {
            sendMovement(deltaTime);
          }
        } catch (e) {
          // Silently continue if networking fails
        }
        
        if (renderer && scene && camera) {
          renderer.render(scene, camera);
          // Debug: render every 60 frames (1 second)
          if (Math.random() < 0.016) {
            console.log('🎮 Enhanced render loop running with movement systems');
          }
        } else {
          console.error('❌ Missing renderer, scene, or camera in basic loop');
        }
      }
      basicAnimate();
    }
    
    console.log('✅ Game initialization complete');
    
  } catch (error) {
    console.error('❌ Game initialization failed:', error);
    console.error('Error stack:', error.stack);
    
    // Try to provide more specific error info
    if (error.message.includes('THREE')) {
      console.error('Three.js library not loaded or incompatible');
    } else if (error.message.includes('canvas')) {
      console.error('Canvas element not found');
    } else if (error.message.includes('scene')) {
      console.error('Scene initialization failed');
    } else {
      console.error('Unknown error type');
    }
  }
}

// Expose globally for ui.js
window.startGame = startGame;

function initThree() {
  console.log('=== INITIALIZING THREE.JS ===');
  
  try {
    // Check for Three.js
    if (typeof THREE === 'undefined') {
      throw new Error('THREE.js is not defined – check script order');
    }
    console.log('✅ THREE.js found');

    // Check for canvas element - wait for DOM if needed
    let canvas = document.getElementById('game-canvas');
    if (!canvas) {
      console.log('Canvas not found, waiting for DOM...');
      // Try again after a short delay
      setTimeout(() => {
        canvas = document.getElementById('game-canvas');
        if (!canvas) {
          throw new Error('Canvas element with id "game-canvas" not found even after delay');
        }
        console.log('✅ Canvas element found after delay');
      }, 100);
      return; // Exit and let timeout handle it
    }
    console.log('✅ Canvas element found');

    // Scene setup
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);
    console.log('✅ Scene created');
    
    // Camera setup
    camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.1,
      1000
    );
    camera.position.set(0, 2, 5);
    camera.lookAt(0, 0, 0);
    console.log('✅ Camera positioned at:', camera.position);
    
    // Renderer setup
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
    console.log('✅ Renderer created');
    
    // CRITICAL: Attach renderer to DOM
    try {
      if (canvas && canvas.parentNode) {
        canvas.parentNode.replaceChild(renderer.domElement, canvas);
        console.log('✅ Renderer attached to DOM (replaced canvas)');
      } else {
        document.body.appendChild(renderer.domElement);
        console.log('✅ Renderer attached to DOM (appended to body)');
      }
      
      // CRITICAL: Test renderer immediately
      renderer.setClearColor(0x87ceeb); // Set clear color to match fog
      console.log('✅ Renderer clear color set to match fog');
      
      // Test render a simple scene to verify renderer works
      const testGeometry = new THREE.BoxGeometry(1, 1, 1);
      const testMaterial = new THREE.MeshBasicMaterial({ color: 0x00ff00 }); // Bright green
      const testMesh = new THREE.Mesh(testGeometry, testMaterial);
      testMesh.position.set(0, 0, -5); // In front of camera
      scene.add(testMesh);
      console.log('✅ Test mesh added to verify renderer works');
      
      // Remove test mesh after 1 second
      setTimeout(() => {
        scene.remove(testMesh);
        console.log('✅ Test mesh removed');
        
        // Add permanent debug cube
        const debugCube = new THREE.Mesh(
          new THREE.BoxGeometry(2, 2, 2),
          new THREE.MeshBasicMaterial({ color: 0xff0000 })
        );
        debugCube.position.set(0, 1, -5);
        scene.add(debugCube);
        console.log('✅ Permanent debug cube added at (0, 1, -5)');
      }, 1000);
      
    } catch (domError) {
      throw new Error('Failed to attach renderer to DOM: ' + domError.message);
    }
    
    // Enable shadows
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    console.log('✅ Renderer configured');
    
    // Clock
    clock = new THREE.Clock();
    console.log('✅ Clock created');
    
    // Setup systems in order with error checking
    console.log('Setting up pointer lock controls...');
    setupPointerLockControls();
    
    console.log('Setting up lighting...');
    setupLighting();
    
    console.log('Creating map...');
    createMap();
    
    console.log('Creating first person gun...');
    try {
      createFirstPersonGun();
    } catch (e) {
      console.error("Weapon system failed but game will continue:", e);
    }
    // Skip camera children logging to avoid potential errors
    console.log('Weapon creation process completed');
    
    // Window resize handler
    window.addEventListener('resize', () => {
      try {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      } catch (resizeError) {
        console.error('Resize handler error:', resizeError);
      }
    });
    
    console.log('✅ Three.js initialized successfully');
    console.log('✅ Scene children count:', scene.children.length);
    
    // Final validation
    if (!scene || !camera || !renderer) {
      throw new Error('Critical Three.js components missing');
    }
    
  } catch (error) {
    console.error('❌ Three.js initialization error:', error);
    console.error('Error details:', error.message);
    console.error('Stack trace:', error.stack);
    throw error; // Re-throw to be caught by startGame
  }
}

function setupLighting() {
  console.log('=== SETTING UP REALISTIC FPS LIGHTING ===');
  
  try {
    if (!scene) {
      throw new Error('Scene not initialized for lighting!');
    }
    
    // Soft ambient lighting for realistic atmosphere
    const ambient = new THREE.AmbientLight(0x87CEEB, 0.3); // Sky blue tint, reduced for better shadows
    scene.add(ambient);
    console.log('✅ Soft ambient light added');
    
    // Main directional sun light
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(100, 200, 100); // Higher position for larger map
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); // Higher resolution for larger map
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 500;
    sun.shadow.camera.left = -200;
    sun.shadow.camera.right = 200;
    sun.shadow.camera.top = 200;
    sun.shadow.camera.bottom = -200;
    scene.add(sun);
    console.log('✅ Enhanced directional sun light added');
    
    // Fill light to reduce harsh shadows
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.4);
    fillLight.position.set(-50, 50, -50);
    scene.add(fillLight);
    console.log('✅ Fill light added');
    
    // Ensure shadow rendering is enabled
    if (renderer && !renderer.shadowMap.enabled) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      console.log('✅ Shadow rendering enabled');
    }
    
    // Add atmospheric fog for depth (adjusted for larger map)
    scene.fog = new THREE.Fog(0x87CEEB, 100, 400); // Sky blue fog for larger area
    console.log('✅ Atmospheric fog added for depth');
    
    // Enhanced sky background
    scene.background = new THREE.Color(0x87CEEB); // Sky blue
    console.log('✅ Sky background set');
    
    console.log('✅ Realistic FPS lighting setup complete');
    
  } catch (error) {
    console.error('❌ Lighting setup error:', error);
  }
}

function setupPointerLockControls() {
  console.log('=== SETTING UP POINTER LOCK ===');
  
  try {
    // Try to use PointerLockControls if available
    if (typeof THREE.PointerLockControls === 'function') {
      controls = new THREE.PointerLockControls(camera, document.body);
      scene.add(controls.getObject());
      
      controls.pointerSpeed = mouseSensitivity;
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = Math.PI * 0.95;
      
      console.log('PointerLockControls initialized');
      
      // Setup click to lock
      const canvas = renderer.domElement;
      canvas.addEventListener('click', () => {
        if (!pointerLocked) {
          console.log('Requesting pointer lock...');
          controls.lock();
        }
      });

      controls.addEventListener('lock', () => {
        pointerLocked = true;
        console.log('Pointer locked - FPS controls active');
      });

      controls.addEventListener('unlock', () => {
        pointerLocked = false;
        console.log('Pointer unlocked');
      });
      
    } else {
      console.warn('PointerLockControls not found - using manual implementation');
      setupManualPointerLock();
    }
  } catch (error) {
    console.error('Pointer lock setup error:', error);
    setupManualPointerLock();
  }
}

function setupManualPointerLock() {
  console.log('Setting up manual pointer lock...');
  
  const canvas = renderer.domElement;
  
  canvas.addEventListener('click', () => {
    if (!pointerLocked) {
      console.log('Requesting manual pointer lock...');
      canvas.requestPointerLock();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
    console.log(pointerLocked ? 'Manual pointer locked' : 'Manual pointer unlocked');
  });

  // Manual mouse movement
  document.addEventListener('mousemove', (e) => {
    if (pointerLocked) {
      const movementX = e.movementX || e.mozMovementX || e.webkitMovementX || 0;
      const movementY = e.movementY || e.mozMovementY || e.webkitMovementY || 0;
      
      // Update yaw and pitch (FIXED: no inversion)
      yaw -= movementX * mouseSensitivity;
      pitch -= movementY * mouseSensitivity;
      
      // Clamp pitch to prevent over-rotation
      pitch = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, pitch));
    }
  });
}

function createProceduralSkybox() {
  const size = 256;
  const faces = [];
  const colors = [
    ['#1a2336', '#0b1020'],
    ['#1a2336', '#0b1020'],
    ['#2a3550', '#0b1020'],
    ['#0b1020', '#05060a'],
    ['#1a2336', '#0b1020'],
    ['#1a2336', '#0b1020']
  ];

  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, colors[i][0]);
    g.addColorStop(1, colors[i][1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // light stars/noise
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let s = 0; s < 110; s++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = Math.random() * 1.4;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    faces.push(c.toDataURL('image/png'));
  }

  const loader = new THREE.CubeTextureLoader();
  return loader.load(faces);
}

function createMap() {
  console.log('=== CREATING REALISTIC COMBAT MAP ===');
  
  try {
    if (!scene) {
      throw new Error('Scene not initialized!');
    }
    console.log('✅ Scene exists for map creation');
    
    // Clear existing colliders
    colliders.length = 0;
    
    // STEP 1 - REALISTIC ASPHALT GROUND
    console.log('Creating realistic asphalt ground...');
    const groundSize = 800;
    const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, 80, 80);
    
    // Create realistic asphalt texture
    const asphaltCanvas = document.createElement('canvas');
    asphaltCanvas.width = 512;
    asphaltCanvas.height = 512;
    const asphaltCtx = asphaltCanvas.getContext('2d');
    
    // Asphalt base color
    asphaltCtx.fillStyle = '#2a2a2a';
    asphaltCtx.fillRect(0, 0, 512, 512);
    
    // Asphalt texture and wear
    for (let i = 0; i < 500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const size = Math.random() * 4 + 1;
      const darkness = Math.random() * 30 - 15;
      asphaltCtx.fillStyle = `rgba(${35 + darkness}, ${35 + darkness}, ${35 + darkness}, 0.6)`;
      asphaltCtx.fillRect(x, y, size, size);
    }
    
    // Street markings
    asphaltCtx.strokeStyle = '#ffffff';
    asphaltCtx.lineWidth = 4;
    asphaltCtx.setLineDash([25, 15]);
    
    // Main street center lines
    asphaltCtx.beginPath();
    asphaltCtx.moveTo(256, 0);
    asphaltCtx.lineTo(256, 512);
    asphaltCtx.stroke();
    
    asphaltCtx.beginPath();
    asphaltCtx.moveTo(0, 256);
    asphaltCtx.lineTo(512, 256);
    asphaltCtx.stroke();
    
    // Crosswalk markings
    asphaltCtx.setLineDash([]);
    asphaltCtx.lineWidth = 8;
    for (let i = 0; i < 5; i++) {
      asphaltCtx.fillRect(240 + i * 8, 240, 4, 32);
      asphaltCtx.fillRect(240, 240 + i * 8, 32, 4);
    }
    
    const asphaltTexture = new THREE.CanvasTexture(asphaltCanvas);
    asphaltTexture.wrapS = THREE.RepeatWrapping;
    asphaltTexture.wrapT = THREE.RepeatWrapping;
    asphaltTexture.repeat.set(80, 80);
    
    const groundMat = new THREE.MeshStandardMaterial({
      map: asphaltTexture,
      roughness: 0.9,
      metalness: 0.05
    });
    
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    console.log('✅ Realistic asphalt ground with street markings added');
    
    // STEP 2 - BUILDING TEXTURES
    console.log('Creating building textures...');
    
    // Create plaster texture
    const plasterCanvas = document.createElement('canvas');
    plasterCanvas.width = 512;
    plasterCanvas.height = 512;
    const plasterCtx = plasterCanvas.getContext('2d');
    
    plasterCtx.fillStyle = '#d4c5b9'; // Sandstone color
    plasterCtx.fillRect(0, 0, 512, 512);
    
    // Add plaster texture details
    for (let i = 0; i < 200; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const size = Math.random() * 6 + 2;
      const darkness = Math.random() * 20 - 10;
      plasterCtx.fillStyle = `rgba(${180 + darkness}, ${160 + darkness}, ${140 + darkness}, 0.3)`;
      plasterCtx.fillRect(x, y, size, size);
    }
    
    const plasterTexture = new THREE.CanvasTexture(plasterCanvas);
    
    // Create brick texture
    const brickCanvas = document.createElement('canvas');
    brickCanvas.width = 512;
    brickCanvas.height = 512;
    const brickCtx = brickCanvas.getContext('2d');
    
    brickCtx.fillStyle = '#8B4513';
    brickCtx.fillRect(0, 0, 512, 512);
    
    // Brick pattern
    brickCtx.strokeStyle = '#654321';
    brickCtx.lineWidth = 2;
    for (let y = 0; y < 512; y += 32) {
      brickCtx.beginPath();
      brickCtx.moveTo(0, y);
      brickCtx.lineTo(512, y);
      brickCtx.stroke();
    }
    for (let x = 0; x < 512; x += 64) {
      brickCtx.beginPath();
      brickCtx.moveTo(x, 0);
      brickCtx.lineTo(x, 512);
      brickCtx.stroke();
    }
    
    const brickTexture = new THREE.CanvasTexture(brickCanvas);
    
    // Building materials
    const plasterMat = new THREE.MeshStandardMaterial({
      map: plasterTexture,
      roughness: 0.8,
      metalness: 0.1
    });
    
    const brickMat = new THREE.MeshStandardMaterial({
      map: brickTexture,
      roughness: 0.9,
      metalness: 0.0
    });
    
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x444444,
      roughness: 0.7,
      metalness: 0.2
    });
    
    // STEP 3 - CREATE BUILDINGS FUNCTION
    function createBuilding(x, z, width, height, depth, material) {
      const building = new THREE.Group();
      
      // Front wall
      const front = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, 0.4),
        material
      );
      front.position.set(0, height/2, depth/2);
      building.add(front);
      
      // Back wall
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, 0.4),
        material
      );
      back.position.set(0, height/2, -depth/2);
      building.add(back);
      
      // Left wall
      const left = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, height, depth),
        material
      );
      left.position.set(-width/2, height/2, 0);
      building.add(left);
      
      // Right wall
      const right = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, height, depth),
        material
      );
      right.position.set(width/2, height/2, 0);
      building.add(right);
      
      // Roof
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.8, 0.4, depth + 0.8),
        roofMat
      );
      roof.position.set(0, height + 0.2, 0);
      building.add(roof);
      
      building.position.set(x, 0, z);
      building.castShadow = true;
      building.receiveShadow = true;
      scene.add(building);
      
      // Add colliders for walls only (not roof)
      colliders.push(new THREE.Box3().setFromObject(front));
      colliders.push(new THREE.Box3().setFromObject(back));
      colliders.push(new THREE.Box3().setFromObject(left));
      colliders.push(new THREE.Box3().setFromObject(right));
      
      return building;
    }
    
    // STEP 4 - CREATE CITY BUILDINGS
    console.log('Creating city buildings...');
    
    // Building 1: Office building
    createBuilding(-100, -50, 25, 12, 20, plasterMat);
    
    // Building 2: Residential building
    createBuilding(100, -50, 20, 8, 18, brickMat);
    
    // Building 3: Shop
    createBuilding(-100, 50, 18, 6, 15, plasterMat);
    
    // Building 4: Apartment building
    createBuilding(100, 50, 30, 15, 25, brickMat);
    
    // Building 5: Small office
    createBuilding(0, -100, 22, 10, 16, plasterMat);
    
    // Building 6: Warehouse
    createBuilding(0, 100, 35, 8, 30, plasterMat);
    
    // Building 7: Corner building
    createBuilding(-150, 0, 20, 10, 18, brickMat);
    
    // Building 8: Corner building
    createBuilding(150, 0, 20, 10, 18, brickMat);
    
    console.log('✅ 8 city buildings with hollow interiors created');
    
    // STEP 5 - STREET PROPS
    console.log('Adding street props...');
    
    // Create car texture
    const carCanvas = document.createElement('canvas');
    carCanvas.width = 256;
    carCanvas.height = 256;
    const carCtx = carCanvas.getContext('2d');
    
    carCtx.fillStyle = '#1e3a8a'; // Blue car
    carCtx.fillRect(0, 0, 256, 256);
    
    // Car details
    carCtx.fillStyle = '#333333';
    carCtx.fillRect(50, 80, 156, 40);
    carCtx.fillStyle = '#87ceeb'; // Windows
    carCtx.fillRect(60, 85, 60, 30);
    carCtx.fillRect(140, 85, 60, 30);
    
    const carTexture = new THREE.CanvasTexture(carCanvas);
    const carMat = new THREE.MeshStandardMaterial({
      map: carTexture,
      roughness: 0.3,
      metalness: 0.7
    });
    
    // Parked cars
    const carPositions = [
      { x: -50, z: -80, rot: Math.PI / 2 },
      { x: 50, z: 80, rot: -Math.PI / 2 },
      { x: -120, z: 0, rot: 0 },
      { x: 120, z: 0, rot: Math.PI }
    ];
    
    carPositions.forEach((pos, index) => {
      const carGroup = new THREE.Group();
      
      // Car body
      const carBody = new THREE.Mesh(
        new THREE.BoxGeometry(8, 2, 4),
        carMat
      );
      carBody.position.set(0, 1, 0);
      carGroup.add(carBody);
      
      // Car roof
      const carRoof = new THREE.Mesh(
        new THREE.BoxGeometry(6, 1.5, 3.5),
        carMat
      );
      carRoof.position.set(0, 2.5, 0);
      carGroup.add(carRoof);
      
      carGroup.position.set(pos.x, 0, pos.z);
      carGroup.rotation.y = pos.rot;
      carGroup.castShadow = true;
      scene.add(carGroup);
      colliders.push(new THREE.Box3().setFromObject(carBody));
    });
    
    // Dumpsters
    const dumpsterMat = new THREE.MeshStandardMaterial({
      color: 0x2d3748,
      roughness: 0.8,
      metalness: 0.3
    });
    
    const dumpsterPositions = [
      { x: -80, z: -30 },
      { x: 80, z: 30 },
      { x: -30, z: 70 },
      { x: 30, z: -70 }
    ];
    
    dumpsterPositions.forEach((pos, index) => {
      const dumpster = new THREE.Mesh(
        new THREE.BoxGeometry(4, 3, 3),
        dumpsterMat
      );
      dumpster.position.set(pos.x, 1.5, pos.z);
      dumpster.castShadow = true;
      scene.add(dumpster);
      colliders.push(new THREE.Box3().setFromObject(dumpster));
    });
    
    // Street lights
    const streetLightPositions = [
      { x: -60, z: -60 },
      { x: 60, z: -60 },
      { x: -60, z: 60 },
      { x: 60, z: 60 },
      { x: -140, z: -140 },
      { x: 140, z: -140 },
      { x: -140, z: 140 },
      { x: 140, z: 140 }
    ];
    
    streetLightPositions.forEach((pos, index) => {
      const streetLightGroup = new THREE.Group();
      
      // Pole
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.15, 6),
        new THREE.MeshStandardMaterial({ color: 0x444444 })
      );
      pole.position.y = 3;
      streetLightGroup.add(pole);
      
      // Lamp
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.4),
        new THREE.MeshStandardMaterial({ 
          color: 0xffffaa,
          emissive: 0xffffaa,
          emissiveIntensity: 0.3
        })
      );
      lamp.position.set(0, 5.5, 0);
      streetLightGroup.add(lamp);
      
      // Light source
      const light = new THREE.PointLight(0xffffaa, 0.5, 20);
      light.position.set(0, 5.5, 0);
      streetLightGroup.add(light);
      
      streetLightGroup.position.set(pos.x, 0, pos.z);
      scene.add(streetLightGroup);
    });
    
    console.log('✅ Street props (cars, dumpsters, lights) added');
    
    // STEP 6 - COVER OBJECTS
    console.log('Adding cover objects...');
    
    // Concrete barriers
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0x666666,
      roughness: 0.8,
      metalness: 0.2
    });
    
    const barrierPositions = [
      { x: -30, z: 0, rot: 0 },
      { x: 30, z: 0, rot: 0 },
      { x: 0, z: -30, rot: Math.PI / 2 },
      { x: 0, z: 30, rot: Math.PI / 2 },
      { x: -70, z: 20, rot: Math.PI / 4 },
      { x: 70, z: -20, rot: -Math.PI / 4 }
    ];
    
    barrierPositions.forEach((pos, index) => {
      const barrier = new THREE.Mesh(
        new THREE.BoxGeometry(8, 2.5, 2),
        barrierMat
      );
      barrier.position.set(pos.x, 1.25, pos.z);
      barrier.rotation.y = pos.rot;
      barrier.castShadow = true;
      scene.add(barrier);
      colliders.push(new THREE.Box3().setFromObject(barrier));
    });
    
    // Wooden crates
    const cratePositions = [
      { x: -40, z: -10, y: 1 },
      { x: 40, z: -10, y: 1 },
      { x: -40, z: 10, y: 1 },
      { x: 40, z: 10, y: 1 },
      { x: -10, z: -40, y: 1 },
      { x: 10, z: 40, y: 1 }
    ];
    
    cratePositions.forEach((pos, index) => {
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(3, 3, 3),
        new THREE.MeshStandardMaterial({
          color: 0x8B4513,
          roughness: 0.9,
          metalness: 0.0
        })
      );
      crate.position.set(pos.x, pos.y, pos.z);
      crate.castShadow = true;
      scene.add(crate);
      colliders.push(new THREE.Box3().setFromObject(crate));
    });
    
    console.log('✅ Cover objects added');
    
    // STEP 7 - DESERT TREES
    console.log('Adding desert trees...');
    
    const treeMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a2b,
      roughness: 0.9,
      metalness: 0.0
    });
    
    const leavesMat = new THREE.MeshStandardMaterial({
      color: 0x2f8f2f,
      roughness: 0.8,
      metalness: 0.0
    });
    
    const treePositions = [
      { x: -180, z: -180 }, { x: 180, z: -180 },
      { x: -180, z: 180 }, { x: 180, z: 180 },
      { x: -120, z: -200 }, { x: 120, z: -200 },
      { x: -120, z: 200 }, { x: 120, z: 200 },
      { x: -200, z: -120 }, { x: 200, z: -120 },
      { x: -200, z: 120 }, { x: 200, z: 120 }
    ];
    
    treePositions.forEach((pos, index) => {
      const treeGroup = new THREE.Group();
      
      // Trunk
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.5, 4),
        treeMat
      );
      trunk.position.set(0, 2, 0);
      trunk.castShadow = true;
      treeGroup.add(trunk);
      
      // Leaves (desert style - more sparse)
      const leaves = new THREE.Mesh(
        new THREE.SphereGeometry(2.5),
        leavesMat
      );
      leaves.position.set(0, 4.5, 0);
      leaves.castShadow = true;
      treeGroup.add(leaves);
      
      treeGroup.position.set(pos.x, 0, pos.z);
      scene.add(treeGroup);
    });
    
    console.log('✅ Desert trees added');
    
    // STEP 8 - BOUNDARY WALLS
    console.log('Creating boundary walls...');
    
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x777777,
      roughness: 0.8,
      metalness: 0.1
    });
    
    const wallHeight = 8;
    const wallThickness = 2;
    const boundarySize = 250;
    
    // Boundary walls
    const northWall = new THREE.Mesh(
      new THREE.BoxGeometry(boundarySize * 2, wallHeight, wallThickness),
      wallMat
    );
    northWall.position.set(0, wallHeight / 2, -boundarySize);
    northWall.castShadow = true;
    northWall.receiveShadow = true;
    scene.add(northWall);
    colliders.push(new THREE.Box3().setFromObject(northWall));
    
    const southWall = new THREE.Mesh(
      new THREE.BoxGeometry(boundarySize * 2, wallHeight, wallThickness),
      wallMat
    );
    southWall.position.set(0, wallHeight / 2, boundarySize);
    southWall.castShadow = true;
    southWall.receiveShadow = true;
    scene.add(southWall);
    colliders.push(new THREE.Box3().setFromObject(southWall));
    
    const eastWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallThickness, wallHeight, boundarySize * 2),
      wallMat
    );
    eastWall.position.set(boundarySize, wallHeight / 2, 0);
    eastWall.castShadow = true;
    eastWall.receiveShadow = true;
    scene.add(eastWall);
    colliders.push(new THREE.Box3().setFromObject(eastWall));
    
    const westWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallThickness, wallHeight, boundarySize * 2),
      wallMat
    );
    westWall.position.set(-boundarySize, wallHeight / 2, 0);
    westWall.castShadow = true;
    westWall.receiveShadow = true;
    scene.add(westWall);
    colliders.push(new THREE.Box3().setFromObject(westWall));
    
    console.log('✅ Boundary walls added');
    
    console.log('✅ Realistic combat map created successfully');
    console.log(`✅ Total objects in scene: ${scene.children.length}`);
    console.log('✅ Map features: 8 buildings, streets, props, trees, lighting');
    
  } catch (error) {
    console.error('❌ Map creation error:', error);
  }
}

function createCanvasTexture(size, drawFn) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createNormalFromHeight(size, heightData) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);

  function h(x, y) {
    x = (x + size) % size;
    y = (y + size) % size;
    return heightData[y * size + x];
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hl = h(x - 1, y);
      const hr = h(x + 1, y);
      const hd = h(x, y - 1);
      const hu = h(x, y + 1);

      const sx = (hl - hr) * 0.8;
      const sy = (hd - hu) * 0.8;

      const nx = sx;
      const ny = sy;
      const nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;

      const r = ((nx / len) * 0.5 + 0.5) * 255;
      const g = ((ny / len) * 0.5 + 0.5) * 255;
      const b = ((nz / len) * 0.5 + 0.5) * 255;

      const i = (y * size + x) * 4;
      img.data[i + 0] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createStoneTextureSet() {
  const size = 256;
  const height = new Float32Array(size * size);

  const map = createCanvasTexture(size, (ctx, s) => {
    ctx.fillStyle = '#7b7f86';
    ctx.fillRect(0, 0, s, s);

    // tile pattern
    const tile = 32;
    for (let y = 0; y < s; y += tile) {
      for (let x = 0; x < s; x += tile) {
        const v = 115 + Math.random() * 30;
        ctx.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
        ctx.fillRect(x, y, tile - 1, tile - 1);
      }
    }

    // noise + cracks
    ctx.strokeStyle = 'rgba(20,20,25,0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      let px = Math.random() * s;
      let py = Math.random() * s;
      ctx.moveTo(px, py);
      for (let k = 0; k < 8; k++) {
        px += (Math.random() - 0.5) * 28;
        py += (Math.random() - 0.5) * 28;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // height data (simple noise)
    const img = ctx.getImageData(0, 0, s, s).data;
    for (let i = 0; i < height.length; i++) {
      height[i] = img[i * 4] / 255;
    }
  });

  const normalMap = createNormalFromHeight(size, height);
  return { map, normalMap };
}

function createBrickTextureSet() {
  const size = 256;
  const height = new Float32Array(size * size);

  const map = createCanvasTexture(size, (ctx, s) => {
    ctx.fillStyle = '#c9b79b';
    ctx.fillRect(0, 0, s, s);

    const brickW = 48;
    const brickH = 24;
    for (let y = 0; y < s; y += brickH) {
      const offset = (Math.floor(y / brickH) % 2) * (brickW / 2);
      for (let x = -offset; x < s; x += brickW) {
        const tint = 190 + Math.random() * 25;
        ctx.fillStyle = `rgb(${tint},${tint - 10},${tint - 30})`;
        ctx.fillRect(x + 1, y + 1, brickW - 2, brickH - 2);
      }
    }

    ctx.strokeStyle = 'rgba(60,50,40,0.35)';
    ctx.lineWidth = 2;
    for (let y = 0; y < s; y += brickH) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y);
      ctx.stroke();
    }

    const img = ctx.getImageData(0, 0, s, s).data;
    for (let i = 0; i < height.length; i++) {
      height[i] = img[i * 4] / 255;
    }
  });

  const normalMap = createNormalFromHeight(size, height);
  return { map, normalMap };
}

function createWoodTextureSet() {
  const size = 256;
  const height = new Float32Array(size * size);

  const map = createCanvasTexture(size, (ctx, s) => {
    ctx.fillStyle = '#6b4a2b';
    ctx.fillRect(0, 0, s, s);

    for (let y = 0; y < s; y++) {
      const v = 80 + Math.sin(y * 0.15) * 18 + Math.random() * 10;
      ctx.fillStyle = `rgb(${v + 60},${v + 35},${v + 15})`;
      ctx.fillRect(0, y, s, 1);
    }

    ctx.strokeStyle = 'rgba(20,10,5,0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      let px = Math.random() * s;
      let py = Math.random() * s;
      ctx.moveTo(px, py);
      for (let k = 0; k < 8; k++) {
        px += (Math.random() - 0.5) * 28;
        py += (Math.random() - 0.5) * 28;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    const img = ctx.getImageData(0, 0, s, s).data;
    for (let i = 0; i < height.length; i++) {
      height[i] = img[i * 4] / 255;
    }
  });

  const normalMap = createNormalFromHeight(size, height);
  return { map, normalMap };
}

function initInput() {
  console.log('=== INITIALIZING INPUT ===');
  
  try {
    // Keyboard controls
    document.addEventListener('keydown', (e) => {
      switch (e.code) {
        case 'KeyW': moveState.forward = true; break;
        case 'KeyS': moveState.backward = true; break;
        case 'KeyA': moveState.left = true; break;
        case 'KeyD': moveState.right = true; break;
        case 'Space': 
          e.preventDefault();
          moveState.jump = true; 
          break;
        case 'ShiftLeft':
        case 'ShiftRight': moveState.sprint = true; break;
        case 'Escape': 
          if (pointerLocked) {
            if (controls) {
              controls.unlock();
            } else {
              document.exitPointerLock();
            }
          }
          break;
        case 'KeyR': beginReload(); break;
        case 'Digit1': switchWeapon('rifle'); break;
        case 'Digit2': switchWeapon('sniper'); break;
        case 'Digit3': switchWeapon('pistol'); break;
      }
    });

    document.addEventListener('keyup', (e) => {
      switch (e.code) {
        case 'KeyW': moveState.forward = false; break;
        case 'KeyS': moveState.backward = false; break;
        case 'KeyA': moveState.left = false; break;
        case 'KeyD': moveState.right = false; break;
        case 'Space': moveState.jump = false; break;
        case 'ShiftLeft':
        case 'ShiftRight': moveState.sprint = false; break;
      }
    });
    
    // Mouse shooting
    document.addEventListener('mousedown', (e) => {
      if (e.button === 0 && pointerLocked) { // Left click
        console.log('🔫 Shooting attempted - pointer locked');
        handleShoot();
      } else if (e.button === 0) {
        console.log('🔫 Click detected but pointer not locked - click canvas first');
      }
    });
    
    console.log('Input initialized successfully');
    
  } catch (error) {
    console.error('Input initialization error:', error);
  }
}

function initNetworking() {
  if (!socket) return;
  socket.on('connect', () => {
    console.log('Socket connected with id', socket.id);
  });

  socket.on('currentPlayers', payload => {
    console.log('Received currentPlayers', payload);

    // Set up local player
    localPlayer = {
      id: payload.me.id,
      username: payload.me.username,
      position: new THREE.Vector3(payload.me.x, payload.me.y, payload.me.z),
      rotationY: payload.me.rotation,
      health: payload.me.health,
      score: payload.me.score,
      lobby: payload.me.lobby
    };

    camera.position.copy(localPlayer.position);

    updateHealthUI(localPlayer.health);
    updateScoreboard();

    // Spawn existing others
    payload.others.forEach(p => {
      spawnRemotePlayer(p);
    });

    updateAmmoUI();
  });

  socket.on('playerJoined', player => {
    spawnRemotePlayer(player);
    addKillFeedMessage(`${player.username} joined the match`);
  });

  socket.on('playerMoved', data => {
    const entry = remotePlayers.get(data.id);
    if (!entry) return;
    entry.targetPosition.set(data.x, data.y, data.z);
    entry.rotationY = data.rotation;
    entry.lastUpdate = Date.now();
  });

  socket.on('playerHit', data => {
    if (localPlayer && data.targetId === localPlayer.id) {
      localPlayer.health = data.newHealth;
      updateHealthUI(localPlayer.health);
      showHitMarker();
    }
  });

  socket.on('playerDied', data => {
    const shooterName = getPlayerName(data.shooterId);
    const targetName = getPlayerName(data.targetId);
    addKillFeedMessage(`${shooterName} eliminated ${targetName}`);
    if (localPlayer && data.shooterId === localPlayer.id) {
      localPlayer.score = data.shooterScore;
      updateScoreboard();
    }
  });

  socket.on('respawn', data => {
    if (!localPlayer) return;
    camera.position.set(data.x, data.y, data.z);
    localPlayer.position.copy(camera.position);
    localPlayer.health = data.health;
    updateHealthUI(localPlayer.health);
  });

  socket.on('playerDisconnected', data => {
    const entry = remotePlayers.get(data.id);
    if (entry) {
      scene.remove(entry.mesh);
      remotePlayers.delete(data.id);
    }
  });
}

function spawnRemotePlayer(p) {
  if (remotePlayers.has(p.id)) return;

  const group = new THREE.Group();

  // Create more detailed player model with different colors
  const playerColor = getPlayerColor(p.id);
  
  // Body
  const bodyGeo = new THREE.BoxGeometry(0.6, 1.2, 0.4);
  const bodyMat = new THREE.MeshStandardMaterial({ 
    color: playerColor.body,
    roughness: 0.7,
    metalness: 0.1
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 1.0;
  body.castShadow = true;
  group.add(body);

  // Head
  const headGeo = new THREE.SphereGeometry(0.3, 16, 16);
  const headMat = new THREE.MeshStandardMaterial({ 
    color: playerColor.head,
    roughness: 0.8,
    metalness: 0.05
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.8;
  head.castShadow = true;
  group.add(head);
  
  // Arms
  const armGeo = new THREE.BoxGeometry(0.15, 0.8, 0.15);
  const armMat = new THREE.MeshStandardMaterial({ 
    color: playerColor.arms,
    roughness: 0.7,
    metalness: 0.1
  });
  
  const leftArm = new THREE.Mesh(armGeo, armMat);
  leftArm.position.set(-0.4, 1.0, 0);
  leftArm.castShadow = true;
  group.add(leftArm);
  
  const rightArm = new THREE.Mesh(armGeo, armMat);
  rightArm.position.set(0.4, 1.0, 0);
  rightArm.castShadow = true;
  group.add(rightArm);
  
  // Legs
  const legGeo = new THREE.BoxGeometry(0.2, 0.8, 0.2);
  const legMat = new THREE.MeshStandardMaterial({ 
    color: playerColor.legs,
    roughness: 0.8,
    metalness: 0.05
  });
  
  const leftLeg = new THREE.Mesh(legGeo, legMat);
  leftLeg.position.set(-0.15, 0.4, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);
  
  const rightLeg = new THREE.Mesh(legGeo, legMat);
  rightLeg.position.set(0.15, 0.4, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);

  // Weapon model for remote player
  const gunGeo = new THREE.BoxGeometry(0.5, 0.1, 0.2);
  const gunMat = new THREE.MeshStandardMaterial({ 
    color: 0x4a5568,
    roughness: 0.3,
    metalness: 0.8
  });
  const gun = new THREE.Mesh(gunGeo, gunMat);
  gun.position.set(0.4, 1.1, -0.1);
  gun.castShadow = true;
  group.add(gun);
  
  // Player name tag
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(0, 0, 0, 0.7)';
  context.fillRect(0, 0, 256, 64);
  context.fillStyle = '#ffffff';
  context.font = '24px Arial';
  context.textAlign = 'center';
  context.fillText(p.username || 'Player', 128, 40);
  
  const texture = new THREE.CanvasTexture(canvas);
  const spriteMaterial = new THREE.SpriteMaterial({ map: texture });
  const sprite = new THREE.Sprite(spriteMaterial);
  sprite.position.set(0, 2.5, 0);
  sprite.scale.set(1, 0.25, 1);
  group.add(sprite);

  const position = new THREE.Vector3(p.x, p.y, p.z);

  group.position.copy(position);
  scene.add(group);

  remotePlayers.set(p.id, {
    mesh: group,
    position: position.clone(),
    targetPosition: position.clone(),
    rotationY: p.rotation || 0,
    username: p.username || 'Player',
    lastUpdate: Date.now()
  });
}

function getPlayerColor(playerId) {
  // Generate consistent colors based on player ID
  const hash = playerId.split('').reduce((a, b) => {
    a = ((a << 5) - a) + b.charCodeAt(0);
    return a & a;
  }, 0);
  
  const hue = Math.abs(hash) % 360;
  const saturation = 40 + (Math.abs(hash >> 8) % 30);
  const lightness = 45 + (Math.abs(hash >> 16) % 20);
  
  return {
    body: `hsl(${hue}, ${saturation}%, ${lightness}%)`,
    head: `hsl(${(hue + 30) % 360}, ${saturation - 10}%, ${lightness + 10}%)`,
    arms: `hsl(${(hue + 60) % 360}, ${saturation}%, ${lightness - 5}%)`,
    legs: `hsl(${(hue + 90) % 360}, ${saturation - 5}%, ${lightness - 10}%)`
  };
}

function getPlayerName(id) {
  if (localPlayer && id === localPlayer.id) return localPlayer.username;
  const entry = remotePlayers.get(id);
  if (entry && entry.username) return entry.username;
  return 'Player';
}

function addKillFeedMessage(msg) {
  if (!killFeed) return;
  const div = document.createElement('div');
  div.textContent = msg;
  killFeed.prepend(div);
  while (killFeed.childElementCount > 6) {
    killFeed.removeChild(killFeed.lastChild);
  }
}

function updateHealthUI(health) {
  const clamped = Math.max(0, Math.min(100, health));
  const ratio = clamped / 100;
  if (healthBarFill) {
    healthBarFill.style.transform = `scaleX(${ratio})`;
  }
  if (healthText) {
    healthText.textContent = `${clamped}`;
  }
}

function updateScoreboard() {
  if (!scoreboardList) return;
  scoreboardList.innerHTML = '';
  if (!localPlayer) return;

  const row = document.createElement('li');
  const nameSpan = document.createElement('span');
  const scoreSpan = document.createElement('span');
  const healthSpan = document.createElement('span');

  nameSpan.className = 'name';
  scoreSpan.className = 'score';
  healthSpan.className = 'health';

  nameSpan.textContent = localPlayer.username;
  scoreSpan.textContent = localPlayer.score;
  healthSpan.textContent = localPlayer.health;

  row.appendChild(nameSpan);
  row.appendChild(scoreSpan);
  row.appendChild(healthSpan);

  scoreboardList.appendChild(row);
}

function handleShoot() {
  console.log('🔫 handleShoot called');
  
  if (!localPlayer) {
    console.log('❌ No local player');
    return;
  }
  if (reloading) {
    console.log('❌ Currently reloading');
    return;
  }

  const weapon = WEAPONS[currentWeaponKey];
  const now = clock.getElapsedTime();
  if (now - lastShotTime < weapon.fireRate) {
    console.log('❌ Fire rate limit not met');
    return;
  }
  if (currentAmmo <= 0) {
    console.log('❌ Out of ammo, reloading');
    beginReload();
    return;
  }

  console.log(`✅ Shooting! Ammo before: ${currentAmmo}, Weapon: ${weapon.name}`);
  lastShotTime = now;
  currentAmmo -= 1;
  console.log(`✅ Ammo after shooting: ${currentAmmo}`);
  
  // Ensure UI elements are available before updating
  if (!ammoText || !weaponName || !ammoContainer) {
    console.log('⚠️ UI elements missing, rechecking...');
    recheckUIElements();
  }
  
  updateAmmoUI();

  // Recoil kick and muzzle flash FX
  recoilKick = Math.min(0.22, recoilKick + weapon.recoil);
  triggerMuzzleFlash();

  const origin = camera.position.clone();
  const directionVec = new THREE.Vector3(0, 0, -1);
  directionVec.applyEuler(camera.rotation);

  // Apply random spread
  directionVec.x += (Math.random() - 0.5) * weapon.spread;
  directionVec.y += (Math.random() - 0.5) * weapon.spread;
  directionVec.normalize();

  raycaster.set(origin, directionVec);

  let closestId = null;
  let closestDist = Infinity;

  remotePlayers.forEach((entry, id) => {
    const box = new THREE.Box3().setFromObject(entry.mesh);
    const hitPoint = new THREE.Vector3();
    if (raycaster.ray.intersectBox(box, hitPoint)) {
      const dist = origin.distanceTo(hitPoint);
      if (dist < closestDist) {
        closestDist = dist;
        closestId = id;
      }
    }
  });

  if (closestId) {
    socket.emit('playerShot', { targetId: closestId, weaponKey: currentWeaponKey });
    showHitMarker();
  }

  spawnTracer(origin, directionVec);
}

function updatePlayerPhysics(deltaTime) {
  try {
    // Get camera direction vectors for proper FPS movement
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    forward.y = 0; // Keep movement on horizontal plane
    forward.normalize();
    
    const right = new THREE.Vector3();
    right.crossVectors(forward, camera.up).normalize(); // FIXED: correct cross product order
    
    // Calculate movement direction relative to camera
    let moveVector = new THREE.Vector3();
    
    // W → move along forward vector
    if (moveState.forward) {
      moveVector.add(forward.clone().multiplyScalar(1));
      console.log('W pressed - adding forward vector:', forward.clone().multiplyScalar(1));
    }
    
    // S → move opposite forward
    if (moveState.backward) {
      moveVector.add(forward.clone().multiplyScalar(-1));
      console.log('S pressed - adding backward vector:', forward.clone().multiplyScalar(-1));
    }
    
    // A → move along right vector (strafe left)
    if (moveState.left) {
      moveVector.add(right.clone().multiplyScalar(-1));
      console.log('A pressed - adding left strafe:', right.clone().multiplyScalar(-1));
      console.log('Right vector for left strafe:', right.clone());
    }
    
    // D → move opposite right (strafe right)
    if (moveState.right) {
      moveVector.add(right.clone().multiplyScalar(1));
      console.log('D pressed - adding right strafe:', right.clone().multiplyScalar(1));
      console.log('Right vector for right strafe:', right.clone());
    }
    
    // Normalize movement vector for consistent speed in all directions
    if (moveVector.length() > 0) {
      moveVector.normalize();
    }
    
    // Debug final movement vector
    if (moveVector.length() > 0) {
      console.log('Final movement vector X:', moveVector.x, 'Z:', moveVector.z);
      console.log('Right vector X:', right.x, 'Z:', right.z);
    }
    
    // Apply movement speed with sprint modifier
    const currentSpeed = moveState.sprint ? SPRINT_SPEED : MOVE_SPEED;
    const targetVelocity = moveVector.multiplyScalar(currentSpeed);
    
    // Apply air control if not on ground
    if (!playerBody.isOnGround) {
      targetVelocity.multiplyScalar(AIR_CONTROL);
    }
    
    // Smooth acceleration using delta time
    const accelerationFactor = 15.0;
    playerBody.velocity.x += (targetVelocity.x - playerBody.velocity.x) * accelerationFactor * deltaTime;
    playerBody.velocity.z += (targetVelocity.z - playerBody.velocity.z) * accelerationFactor * deltaTime;
    
    // Apply friction when on ground
    if (playerBody.isOnGround) {
      const frictionFactor = Math.pow(FRICTION, deltaTime);
      playerBody.velocity.x *= frictionFactor;
      playerBody.velocity.z *= frictionFactor;
    }
    
    // Handle jumping with improved mechanics
    if (moveState.jump && playerBody.isOnGround) {
      playerBody.velocity.y = JUMP_FORCE;
      playerBody.isOnGround = false;
    }
    
    // Apply gravity
    playerBody.velocity.y -= GRAVITY * deltaTime;
    
    // Update position using velocity and delta time
    const newPosition = playerBody.position.clone();
    newPosition.x += playerBody.velocity.x * deltaTime;
    newPosition.y += playerBody.velocity.y * deltaTime;
    newPosition.z += playerBody.velocity.z * deltaTime;
    
    // Improved ground collision
    if (newPosition.y <= playerBody.height) {
      newPosition.y = playerBody.height;
      playerBody.velocity.y = 0;
      playerBody.isOnGround = true;
    }
    
    // Simple wall collision (prevent going outside bounds)
    const bounds = 45;
    newPosition.x = Math.max(-bounds, Math.min(bounds, newPosition.x));
    newPosition.z = Math.max(-bounds, Math.min(bounds, newPosition.z));
    
    // Update player position
    playerBody.position.copy(newPosition);
    
    // Update camera position and rotation
    if (controls && pointerLocked) {
      const controlsObject = controls.getObject();
      camera.position.copy(controlsObject.position);
      camera.rotation.copy(controlsObject.rotation);
    } else {
      camera.position.lerp(playerBody.position, 0.1);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;
    }
    
  } catch (error) {
    console.error('Physics update error:', error);
  }
}

function switchWeaponModel(weaponKey) {
  // Remove current gun if exists
  if (viewGun) {
    camera.remove(viewGun);
  }
  
  // Add new weapon model
  const newGunModel = weaponModels[weaponKey];
  if (!newGunModel) return;
  
  viewGun = newGunModel.clone();
  
  // Position based on weapon type - adjusted for better visibility
  switch(weaponKey) {
    case 'rifle':
      viewGun.position.set(0.4, -0.3, -0.8);
      viewGun.rotation.set(0.05, -0.1, 0);
      break;
    case 'sniper':
      viewGun.position.set(0.35, -0.25, -0.9);
      viewGun.rotation.set(0.03, -0.08, 0);
      break;
    case 'pistol':
      viewGun.position.set(0.45, -0.35, -0.7);
      viewGun.rotation.set(0.08, -0.12, 0);
      break;
  }
  
  camera.add(viewGun);
  
  // Add muzzle flash to new gun
  muzzleLight = new THREE.PointLight(0xffaa00, 0, 8, 2.5);
  
  // Position muzzle light based on weapon type
  switch(weaponKey) {
    case 'rifle':
      muzzleLight.position.set(0.08, 0.03, -1.0);
      break;
    case 'sniper':
      muzzleLight.position.set(0.0, 0.0, -1.3);
      break;
    case 'pistol':
      muzzleLight.position.set(0.0, 0.0, -0.7);
      break;
  }
  
  viewGun.add(muzzleLight);

  const flashMat = new THREE.MeshStandardMaterial({
    color: 0xffcc00,
    emissive: 0xff9900,
    emissiveIntensity: 3,
    transparent: true,
    opacity: 0
  });
  muzzleMesh = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.15, 6), flashMat);
  muzzleMesh.rotation.x = Math.PI / 2;
  muzzleMesh.position.copy(muzzleLight.position);
  viewGun.add(muzzleMesh);
  
  console.log(`Switched to ${weaponKey} weapon`);
}

function switchWeapon(key) {
  if (!WEAPONS[key] || currentWeaponKey === key) return;
  
  currentWeaponKey = key;
  currentAmmo = WEAPONS[key].maxAmmo;
  reloading = false;
  
  // Switch weapon model
  switchWeaponModel(key);
  
  // Update weapon slot UI
  weaponSlots.forEach(slot => {
    slot.classList.remove('active');
    if (slot.dataset.weapon === key) {
      slot.classList.add('active');
    }
  });
  
  updateAmmoUI();
}

function beginReload() {
  if (reloading) return;
  const weapon = WEAPONS[currentWeaponKey];
  reloading = true;
  updateAmmoUI();
  
  setTimeout(() => {
    currentAmmo = weapon.maxAmmo;
    reloading = false;
    updateAmmoUI();
  }, weapon.reloadTime * 1000);
}

function createWeaponModels() {
  // Create different gun models for each weapon type
  
  // Rifle model (default)
  weaponModels.rifle = createRifleModel();
  
  // Sniper model
  weaponModels.sniper = createSniperModel();
  
  // Pistol model
  weaponModels.pistol = createPistolModel();
}

function createRifleModel() {
  const gunGroup = new THREE.Group();

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x2c3e50,
    roughness: 0.2,
    metalness: 0.8
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1a252f,
    roughness: 0.3,
    metalness: 0.9
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x0f1419,
    roughness: 0.9,
    metalness: 0.1
  });
  const sightMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.1,
    metalness: 0.95
  });

  // Main receiver body - made larger for visibility
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.8), metalMat);
  receiver.position.set(0.0, 0.0, -0.1);
  gunGroup.add(receiver);

  // Pistol grip
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.3, 0.2), gripMat);
  grip.position.set(-0.08, -0.25, 0.15);
  grip.rotation.z = 0.1;
  gunGroup.add(grip);

  // Barrel - made longer and thicker for visibility
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 12), darkMetalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0.08, 0.03, -0.8);
  gunGroup.add(barrel);

  // Muzzle brake
  const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.1, 8), darkMetalMat);
  muzzleBrake.rotation.x = Math.PI / 2;
  muzzleBrake.position.set(0.08, 0.03, -1.1);
  gunGroup.add(muzzleBrake);

  // Iron sights
  const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.02), sightMat);
  rearSight.position.set(-0.05, 0.1, -0.15);
  gunGroup.add(rearSight);

  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.02), sightMat);
  frontSight.position.set(0.08, 0.08, -0.8);
  gunGroup.add(frontSight);

  // Magazine
  const magazine = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.04), darkMetalMat);
  magazine.position.set(0.0, -0.1, 0.3);
  gunGroup.add(magazine);

  // Charging handle
  const chargingHandle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.03), metalMat);
  chargingHandle.position.set(0.0, 0.1, -0.4);
  gunGroup.add(chargingHandle);

  return gunGroup;
}

function createSniperModel() {
  const gunGroup = new THREE.Group();

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.15,
    metalness: 0.85
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x0d0d0d,
    roughness: 0.2,
    metalness: 0.9
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x2a2a2a,
    roughness: 0.8,
    metalness: 0.2
  });

  // Long barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 16), darkMetalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0.0, 0.0, -0.6);
  gunGroup.add(barrel);

  // Receiver body
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.4), metalMat);
  receiver.position.set(0.0, 0.0, 0.2);
  gunGroup.add(receiver);

  // Sniper scope
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 12), metalMat);
  scope.rotation.z = Math.PI / 2;
  scope.position.set(0.0, 0.15, 0.1);
  gunGroup.add(scope);

  // Scope lenses
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x000033,
    roughness: 0.0,
    metalness: 0.1,
    transparent: true,
    opacity: 0.8
  });
  
  const frontLens = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), lensMat);
  frontLens.position.set(-0.2, 0.15, 0.1);
  frontLens.rotation.y = Math.PI / 2;
  gunGroup.add(frontLens);
  
  const rearLens = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), lensMat);
  rearLens.position.set(0.2, 0.15, 0.1);
  rearLens.rotation.y = Math.PI / 2;
  gunGroup.add(rearLens);

  // Bipod
  const bipodLeft = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.02), darkMetalMat);
  bipodLeft.position.set(-0.08, -0.08, -0.8);
  bipodLeft.rotation.z = 0.3;
  gunGroup.add(bipodLeft);
  
  const bipodRight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.02), darkMetalMat);
  bipodRight.position.set(0.08, -0.08, -0.8);
  bipodRight.rotation.z = -0.3;
  gunGroup.add(bipodRight);

  // Stock
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.4), gripMat);
  stock.position.set(0.0, -0.05, 0.6);
  gunGroup.add(stock);

  return gunGroup;
}

function createPistolModel() {
  const gunGroup = new THREE.Group();

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x4a4a4a,
    roughness: 0.3,
    metalness: 0.7
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.9,
    metalness: 0.1
  });

  // Slide - made larger for visibility
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.15, 0.3), metalMat);
  slide.position.set(0.0, 0.05, -0.05);
  gunGroup.add(slide);

  // Frame - made larger
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.2), metalMat);
  frame.position.set(0.0, -0.02, 0.05);
  gunGroup.add(frame);

  // Barrel - made thicker
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.25, 8), metalMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0.0, 0.0, -0.25);
  gunGroup.add(barrel);

  // Grip - made larger
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.1), gripMat);
  grip.position.set(0.0, -0.18, 0.08);
  gunGroup.add(grip);

  // Trigger guard
  const triggerGuard = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 4, 8), metalMat);
  triggerGuard.position.set(0.0, -0.08, 0.05);
  triggerGuard.rotation.x = Math.PI / 2;
  gunGroup.add(triggerGuard);

  // Sights - made larger
  const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.008), metalMat);
  rearSight.position.set(0.0, 0.12, -0.1);
  gunGroup.add(rearSight);

  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.04, 0.008), metalMat);
  frontSight.position.set(0.0, 0.1, -0.25);
  gunGroup.add(frontSight);

  return gunGroup;
}

function createFirstPersonGun() {
  console.log('=== CREATING FIRST PERSON GUN ===');
  
  // CRITICAL SAFETY CHECK: Ensure camera and scene exist
  if (!camera || !scene) {
    console.error('Camera or scene not ready yet, skipping weapon creation');
    return;
  }
  
  console.log('✅ Camera and scene ready, proceeding with gun creation');
  
  try {
    // FEATURE 1 - FPS VIEWMODEL SYSTEM
    // Create a weapon holder group that follows camera
    let weaponHolder = new THREE.Group();
    camera.add(weaponHolder);
    console.log('✅ Weapon holder group added to camera');
    
    // Position weapon holder in front of camera for better FPS visibility
    weaponHolder.position.set(0.1, -0.3, -0.5); // More centered and closer
    console.log('✅ Weapon holder positioned at:', weaponHolder.position);
    
    // FEATURE 2 - ADD REALISTIC HANDS MODEL
    // Create more realistic hands with better positioning
    const handGeometry = new THREE.BoxGeometry(0.08, 0.15, 0.12);
    const handMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd7b5, // Skin tone
      roughness: 0.8,
      metalness: 0.1
    });
    
    // Left hand - positioned to grip the rifle (more centered)
    const leftHand = new THREE.Mesh(handGeometry, handMaterial);
    leftHand.position.set(-0.02, -0.03, -0.12);
    leftHand.rotation.z = 0.1; // Slight rotation for natural grip
    weaponHolder.add(leftHand);
    console.log(' Left hand added at:', leftHand.position);
    
    // Right hand - positioned near trigger (more centered)
    const rightHand = new THREE.Mesh(handGeometry, handMaterial);
    rightHand.position.set(0.04, -0.05, -0.02);
    rightHand.rotation.z = -0.05; // Slight rotation for trigger hand
    weaponHolder.add(rightHand);
    console.log(' Right hand added at:', rightHand.position);
    
    // Add fingers for more realistic look
    const fingerGeometry = new THREE.BoxGeometry(0.02, 0.08, 0.02);
    const fingerMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd7b5,
      roughness: 0.8,
      metalness: 0.1
    });
    
    // Left hand fingers on foregrip (adjusted for new position)
    for (let i = 0; i < 3; i++) {
      const finger = new THREE.Mesh(fingerGeometry, fingerMaterial);
      finger.position.set(-0.02 + i * 0.015, -0.03, -0.15);
      weaponHolder.add(finger);
    }
    
    // Right hand fingers near trigger (adjusted for new position)
    for (let i = 0; i < 3; i++) {
      const finger = new THREE.Mesh(fingerGeometry, fingerMaterial);
      finger.position.set(0.03 + i * 0.01, -0.05, 0);
      weaponHolder.add(finger);
    }
    
    // FEATURE 3 - ADD RIFLE MODEL
    // Create a basic rifle model using simple geometry
    const gunGroup = new THREE.Group();
    
    // Rifle body - made larger for better visibility
    const bodyGeometry = new THREE.BoxGeometry(0.6, 0.15, 0.15);
    const bodyMaterial = new THREE.MeshBasicMaterial({
      color: 0x666666, // Lighter gray for better visibility
      roughness: 0.3,
      metalness: 0.7
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.position.set(0, 0, 0);
    gunGroup.add(body);
    console.log(' Rifle body added at:', body.position);
    
    // Rifle barrel - made larger for better visibility
    const barrelGeometry = new THREE.CylinderGeometry(0.03, 0.03, 0.7);
    const barrelMaterial = new THREE.MeshBasicMaterial({
      color: 0x444444, // Lighter metal color
      roughness: 0.2,
      metalness: 0.9
    });
    const barrel = new THREE.Mesh(barrelGeometry, barrelMaterial);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(0, 0.05, 0.25);
    gunGroup.add(barrel);
    console.log(' Rifle barrel added at:', barrel.position);
    
    // Rifle stock
    const stockGeometry = new THREE.BoxGeometry(0.15, 0.05, 0.05);
    const stockMaterial = new THREE.MeshStandardMaterial({
      color: 0x222222, // Darker gray
      roughness: 0.4,
      metalness: 0.6
    });
    const stock = new THREE.Mesh(stockGeometry, stockMaterial);
    stock.position.set(-0.1, -0.02, 0.1);
    stock.rotation.x = Math.PI / 12;
    gunGroup.add(stock);
    console.log(' Rifle stock added at:', stock.position);
    
    // Add rifle to weapon holder - positioned to align with hands
    gunGroup.position.set(0, -0.05, -0.2); // Centered with hands
    weaponHolder.add(gunGroup);
    console.log(' Rifle model added to weapon holder at:', gunGroup.position);
    
    // Add muzzle flash to rifle
    let muzzleLight = new THREE.PointLight(0xffaa00, 0, 8, 2.5);
    muzzleLight.position.set(0, 0.05, -0.15); // Adjusted position
    gunGroup.add(muzzleLight);
    
    const flashMat = new THREE.MeshStandardMaterial({
      color: 0xffcc00,
      emissive: 0xff9900,
      emissiveIntensity: 3,
      transparent: true,
      opacity: 0
    });
    let muzzleMesh = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.15, 6), flashMat);
    muzzleMesh.rotation.x = Math.PI / 2;
    muzzleMesh.position.copy(muzzleLight.position);
    gunGroup.add(muzzleMesh);
    console.log(' Muzzle flash added to rifle at:', muzzleMesh.position);
    
    // Store reference to viewGun for animations
    let viewGun = weaponHolder;
    
    // DEBUG: Add test cube to verify camera attachment
    const testCube = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xff0000 })
    );
    testCube.position.set(0.3, -0.3, -1); // Front of camera
    camera.add(testCube);
    console.log(' Debug cube added to test camera attachment at:', testCube.position);
    
    // Ensure all gun parts are visible
    weaponHolder.traverse((child) => {
      if (child.isMesh) {
        child.visible = true;
        child.castShadow = true;
        child.frustumCulled = false; // Prevent culling
      }
    });
    console.log(' All gun parts set to visible and not culled');
    
    console.log(' Final weapon holder position:', weaponHolder.position);
    console.log(' Final weapon holder scale:', weaponHolder.scale);
    console.log('✅ First person gun creation completed successfully!');
    
  } catch (error) {
    console.error('❌ First person gun creation error:', error);
    throw error;
  }
}

function updateGunAnimation(deltaTime) {
  if (!viewGun) return;
  
  // Simple bobbing effect when moving
  const speed = Math.sqrt(
    playerBody.velocity.x * playerBody.velocity.x + 
    playerBody.velocity.z * playerBody.velocity.z
  );
  
  if (speed > 0.1) {
    const bobAmount = Math.sin(Date.now() * 0.01) * 0.002;
    const swayAmount = Math.cos(Date.now() * 0.008) * 0.001;
    
    viewGun.position.x += swayAmount;
    viewGun.position.y += bobAmount;
  }
}

function updateRemotePlayers(deltaTime) {
  // Basic remote player update (simplified for now)
  remotePlayers.forEach((entry, id) => {
    if (entry.targetPosition) {
      entry.position.lerp(entry.targetPosition, deltaTime * 10);
      entry.mesh.position.copy(entry.position);
    }
  });
}

function sendMovement(deltaTime) {
  if (!localPlayer || !socket) return;
  
  lastMoveSend += deltaTime;
  if (lastMoveSend < MOVE_SEND_RATE) return;
  lastMoveSend = 0;

  socket.emit('playerMove', {
    x: playerBody.position.x,
    y: playerBody.position.y,
    z: playerBody.position.z,
    rotation: yaw
  });
}

function animate() {
  try {
    requestAnimationFrame(animate);
    
    const deltaTime = clock.getDelta();
    
    // Update player physics and movement
    updatePlayerPhysics(deltaTime);
    
    // Update gun animation
    updateGunAnimation(deltaTime);
    
    // Update visual effects
    updateFx(deltaTime);
    
    // Update remote players
    updateRemotePlayers(deltaTime);
    
    // Send movement to server
    sendMovement(deltaTime);
    
    // CRITICAL: Render the scene
    if (renderer && scene && camera) {
      renderer.render(scene, camera);
    } else {
      console.error('❌ Missing renderer, scene, or camera!');
      console.error('Renderer exists:', !!renderer);
      console.error('Scene exists:', !!scene);
      console.error('Camera exists:', !!camera);
    }
    
  } catch (error) {
    console.error('❌ Animation loop error:', error);
    console.error('Animation error details:', error.message);
  }
}

function updateGunAnimation(deltaTime) {
  if (!viewGun) return;
  
  // Simple bobbing effect when moving
  const speed = Math.sqrt(
    playerBody.velocity.x * playerBody.velocity.x + 
    playerBody.velocity.z * playerBody.velocity.z
  );
  
  if (speed > 0.1) {
    const bobAmount = Math.sin(Date.now() * 0.01) * 0.002;
    const swayAmount = Math.cos(Date.now() * 0.008) * 0.001;
    
    viewGun.position.x += swayAmount;
    viewGun.position.y += bobAmount;
  }
}


function updateRemotePlayers(deltaTime) {
  // Basic remote player update (simplified for now)
  remotePlayers.forEach((entry, id) => {
    if (entry.targetPosition) {
      entry.position.lerp(entry.targetPosition, deltaTime * 10);
      entry.mesh.position.copy(entry.position);
    }
  });
}

function sendMovement(deltaTime) {
  if (!localPlayer || !socket) return;
  
  lastMoveSend += deltaTime;
  if (lastMoveSend < MOVE_SEND_RATE) return;
  lastMoveSend = 0;

  socket.emit('playerMove', {
    x: playerBody.position.x,
    y: playerBody.position.y,
    z: playerBody.position.z,
    rotation: yaw
  });
}

function triggerMuzzleFlash() {
  if (!muzzleLight || !muzzleMesh) return;
  
  // More dramatic muzzle flash
  muzzleLight.intensity = 50;
  muzzleLight.color.setHex(0xffaa00);
  
  muzzleMesh.material.opacity = 1;
  muzzleMesh.material.emissiveIntensity = 4;
  
  // Add some randomness to flash
  muzzleMesh.scale.set(
    0.8 + Math.random() * 0.4,
    0.8 + Math.random() * 0.4,
    1.2 + Math.random() * 0.6
  );
  
  fxObjects.push({ obj: muzzleLight, ttl: 0.04, type: 'muzzleLight' });
  fxObjects.push({ obj: muzzleMesh, ttl: 0.06, type: 'muzzleMesh' });
}

function spawnTracer(origin, dir) {
  const len = 14;
  const p1 = origin.clone();
  const p2 = origin.clone().addScaledVector(dir, len);
  const geom = new THREE.BufferGeometry().setFromPoints([p1, p2]);
  const mat = new THREE.LineBasicMaterial({ color: 0xfff1c1, transparent: true, opacity: 0.8 });
  const line = new THREE.Line(geom, mat);
  scene.add(line);
  fxObjects.push({ obj: line, ttl: 0.08 });
}

function updateFx(deltaTime) {
  for (let i = fxObjects.length - 1; i >= 0; i--) {
    fxObjects[i].ttl -= deltaTime;
    if (fxObjects[i].ttl <= 0) {
      const o = fxObjects[i].obj;
      if (o && o.isLight) {
        o.intensity = 0;
      } else if (o && o.material && typeof o.material.opacity === 'number') {
        o.material.opacity = 0;
      } else if (o) {
        scene.remove(o);
        if (o.geometry) o.geometry.dispose?.();
        if (o.material) o.material.dispose?.();
      }
      fxObjects.splice(i, 1);
    } else {
      const o = fxObjects[i].obj;
      if (o && o.material && typeof o.material.opacity === 'number') {
        o.material.opacity = Math.min(o.material.opacity, fxObjects[i].ttl / 0.08);
      }
    }
  }
}

function showHitMarker() {
  if (!hitMarker) return;
  hitMarker.style.opacity = '1';
  hitMarker.style.transform = 'translate(-50%, -50%) scale(1.2)';
  setTimeout(() => {
    hitMarker.style.opacity = '0';
    hitMarker.style.transform = 'translate(-50%, -50%) scale(1)';
  }, 120);
}
