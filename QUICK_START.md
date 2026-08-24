# Quick Start Guide

## 🚀 Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Start Development Server
```bash
npm run dev
```

The game will be available at `http://localhost:3000`

### 3. Open in Browser
Navigate to `http://localhost:3000` in your browser (or use the built-in Cursor browser)

## 🎮 How to Play

### Galaxy Map

When you first start, you'll see the **Galaxy Map** with 75 star systems:

- **🟢 Green Circle** - Your current location (Alpha Prime)
- **🔴 Red Stars** - Red dwarf stars
- **🟡 Yellow Stars** - Yellow stars (like our Sun)
- **🔵 Blue Stars** - Blue giant stars
- **⚪ White Stars** - White dwarf stars

**Controls:**
- **Arrow Keys** - Pan the camera around the galaxy
- **Mouse Wheel** - Zoom in/out
- **Middle Mouse + Drag** - Pan with mouse
- **Hover over Star** - See star information
- **Click Star** - Warp to that star system
- **ENTER** - Enter your current star system

### Star System View

After entering a system, you'll see:

- **Central Star** - The star you're orbiting (with beautiful glow effects)
- **Planets** - Colored spheres orbiting the star
- **Asteroids** - Rocky debris scattered throughout the system
- **Your Ship** - Green triangle in the center

**Ship Controls:**
- **W or ↑** - Thrust forward
- **S or ↓** - Reverse thrust / Brake
- **A or ←** - Rotate left
- **D or →** - Rotate right
- **ESC** - Return to Galaxy Map

**Ship Status (Top Right):**
- **Hull** - Your ship's structural integrity
- **Shields** - Energy shield strength
- **Fuel** - Remaining fuel for thrusters
- **Speed** - Current velocity in m/s

### Tips

1. **Explore the Galaxy** - Each star system is procedurally generated and unique!
2. **Check Asteroid Resources** - Some asteroids contain gold, iron, or titanium (mining coming in future update)
3. **Watch Your Fuel** - Thrusting consumes fuel (refueling system coming soon)
4. **Inertia is Real** - Your ship has momentum - plan your movements!
5. **Discover New Systems** - Warp to unvisited stars to expand your map

## 🎯 Current Features

✅ **Galaxy Exploration** - 75 procedurally generated star systems
✅ **Realistic Ship Physics** - Inertia-based movement
✅ **Beautiful Visuals** - Glowing stars, orbiting planets, particle effects
✅ **Procedural Generation** - Every system is unique but consistent
✅ **Smooth Controls** - Responsive keyboard and mouse input

## 🔮 Coming Soon

- 🔄 Resource Mining
- 🤖 NPC Ships with AI
- ⚔️ Combat System
- 🤝 Faction Relationships
- 💬 Dialogue System
- 💾 Save/Load Game
- 🎯 Quests and Missions

## 🐛 Known Issues

- Particle effects may not work in some browsers (graceful fallback in place)
- Ship speed display stays at 0 m/s when camera follows closely (visual only, physics work correctly)

## 🛠️ Development

### Build for Production
```bash
npm run build
```

### Preview Production Build
```bash
npm run preview
```

### Project Structure
```
src/
├── scenes/          # Game scenes (Galaxy Map, Star System)
├── entities/        # Game objects (Ships)
├── systems/         # Game systems (Procedural Gen, AI, Factions)
├── types/           # TypeScript definitions
└── config/          # Phaser configuration
```

## 📚 Learn More

- Check `README.md` for full game description and lore
- See `IMPLEMENTATION_SUMMARY.md` for technical details
- View source code for implementation details

## 🎮 Enjoy Your Journey!

You are a human pilot lost in a distant galaxy. Explore, survive, and find your way home... or make a new one among the stars.

**Good luck, Commander! 🚀**
