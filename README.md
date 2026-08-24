# Terrestrial - Starship Simulator

A 2D top-down starship simulator game set in a distant galaxy. Explore procedurally generated star systems, engage with AI-driven NPC factions, mine resources, and survive in an open-world sandbox.

## 🎮 Game Features

### Current Implementation (Phase 1-3)
- ✅ **Galaxy Map Navigation** - Explore a procedurally generated galaxy with 75+ star systems
- ✅ **Star System Exploration** - Each system contains planets, asteroids, and resources
- ✅ **Realistic Ship Physics** - Inertia-based movement with thrust and rotation controls
- ✅ **Planetary Gravity & Orbits** - Planets exert gravitational pull; enter stable orbits or escape with thrust
- ✅ **Procedural Generation** - Consistent, seeded generation for every star system
- ✅ **Beautiful Visuals** - Glowing stars, orbiting planets, and particle effects

### Future Features (Planned)
- 🔄 **Resource Mining** - Extract gold, iron, and titanium from asteroids
- 🔄 **NPC AI & Goals** - Intelligent NPCs with procedurally generated objectives
- 🔄 **Combat System** - Ship-to-ship combat with weapons and shields
- 🔄 **Faction Relationships** - 11 factions with dynamic relationship tracking
- 🔄 **Dialogue System** - Communicate with NPCs to discover goals and form alliances
- 🔄 **Quest System** - Procedural missions and random encounters
- 🔄 **Save/Load** - Persistent galaxy state across sessions

## 🎯 Game Story

You are a Human pilot whose ship has been lost in space, far from Earth. You've emerged in an unfamiliar distant galaxy filled with unknown alien species. Your mission: explore this new galaxy, forge alliances, gather resources, and either find a way home or discover a new place to call home.

## 🕹️ Controls

### Galaxy Map
- **Arrow Keys** - Pan the camera
- **Mouse Wheel** - Zoom in/out
- **Click Star** - Warp to star system
- **Middle Mouse Drag** - Pan camera with mouse

### Star System
- **W/↑** - Thrust forward
- **S/↓** - Reverse thrust / Brake
- **A/←** - Rotate left
- **D/→** - Rotate right
- **ESC** - Return to galaxy map

## 🚀 Getting Started

### Prerequisites
- Node.js (v18 or higher)
- npm or yarn

### Installation

1. Install dependencies:
```bash
npm install
```

2. Start the development server:
```bash
npm run dev
```

3. Open your browser to `http://localhost:3000`

### Build for Production

```bash
npm run build
npm run preview
```

## 🏗️ Technical Stack

- **Phaser 3** - Game framework with physics and rendering
- **TypeScript** - Type-safe development for complex systems
- **Vite** - Fast dev server with hot module replacement
- **HTML5 Canvas** - Rendering target

## 📁 Project Structure

```
src/
├── main.ts                 # Entry point
├── config/
│   └── gameConfig.ts       # Phaser configuration
├── scenes/
│   ├── GalaxyMapScene.ts   # Galaxy navigation scene
│   └── StarSystemScene.ts  # Star system exploration scene
├── entities/
│   ├── Ship.ts             # Base ship class
│   └── PlayerShip.ts       # Player-controlled ship
├── systems/
│   ├── ProceduralGenerator.ts  # System generation
│   ├── FactionManager.ts       # Faction relationships
│   └── AIGoalSystem.ts         # NPC AI goals (foundation)
└── types/
    └── game.d.ts           # TypeScript type definitions
```

## 🎨 Game Design Philosophy

**Influences:** Star Trek Voyager, Lost in Space, FTL: Faster Than Light

The game focuses on:
- **Realistic AI** - NPCs with goals and personalities that react to player actions
- **Emergent Gameplay** - Procedural situations create unique stories
- **Player Choice** - Help or hinder NPCs, forge alliances or make enemies
- **Exploration** - Discover new systems and uncover the galaxy's secrets

## 🔧 Development

This is an iterative project. Current phase focuses on core mechanics. Future phases will add:
- Resource mining and ship upgrades
- Complex NPC AI with goal-driven behavior
- All 10 alien factions with unique traits
- Combat and dialogue systems
- Procedural quest generation

## 📝 License

This project is open source and available for modification and learning.

---

**Note:** This game is in active development. Features and gameplay are subject to change.
