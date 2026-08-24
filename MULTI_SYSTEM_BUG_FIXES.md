# Multi-System Bug Fixes

## Overview
Fixed critical bugs that occurred when transitioning between star systems, including inventory loss and asteroids not disappearing in new systems.

---

## 🐛 Bug 1: Inventory Clearing When Changing Systems

### Problem
When the player visited a new star system after mining resources in a previous system, their entire cargo bay inventory would be cleared and reset to empty.

### Root Cause
The `StarSystemScene` was creating a brand new `PlayerShip` instance every time the scene was entered. Since the `PlayerShip` constructor initializes an empty inventory, all collected resources were lost when transitioning between systems.

**Problematic code:**
```typescript
// Create player ship
this.playerShip = new PlayerShip(this, 0, 0);
```

Every new `PlayerShip` instance started with:
```typescript
// Initialize inventory with empty slots
for (let i = 0; i < this.maxCargoSlots; i++) {
  this.inventory.push({ item: null });
}
```

### Solution
Implemented inventory persistence using Phaser's game registry:

1. **Save inventory when leaving a system:**
   - Added to `returnToGalaxyMap()` method
   - Added to scene `shutdown` event (safety measure)

2. **Restore inventory when entering a system:**
   - Check registry for saved inventory
   - Apply it to the new PlayerShip instance

**Fixed code in `init()` method:**
```typescript
init(data: { starSystem: StarSystem; stars: StarSystem[] }) {
  this.starSystem = data.starSystem;
  this.allStars = data.stars;
  
  // Save inventory when scene shuts down (safety measure)
  this.events.once('shutdown', () => {
    if (this.playerShip) {
      this.registry.set('playerInventory', this.playerShip.inventory);
    }
  });
}
```

**Fixed code in `create()` method:**
```typescript
// Create player ship
this.playerShip = new PlayerShip(this, 0, 0);

// Restore inventory from registry if it exists
const savedInventory = this.registry.get('playerInventory');
if (savedInventory) {
  this.playerShip.inventory = savedInventory;
}
```

**Fixed code in `returnToGalaxyMap()` method:**
```typescript
private returnToGalaxyMap() {
  console.log('📍 Returning to galaxy map');
  
  // Save inventory to registry before leaving
  this.registry.set('playerInventory', this.playerShip.inventory);
  
  this.scene.start('GalaxyMapScene');
}
```

### Result
✅ Player's cargo bay inventory now **persists across all star systems**
✅ Collected resources remain in inventory when traveling between systems
✅ Inventory is preserved even if the player quits to galaxy map and returns

---

## 🐛 Bug 2: Asteroids Not Disappearing in New Systems

### Problem
In the first star system visited, asteroids would properly explode and disappear when mined. However, in subsequent systems, asteroids would explode but remain visible on screen.

### Root Cause
**Array synchronization failure** caused by Phaser scene reuse:

When a scene is stopped and restarted, Phaser reuses the scene instance. The class property arrays (`planets`, `asteroids`, `asteroidsData`) were initialized as empty arrays when the class was instantiated, but they were **never cleared** when entering a new system.

**Sequence of events causing the bug:**

1. **First System (Alpha Prime):**
   - `asteroids = []` (empty from initialization)
   - Draw 41 asteroids → `asteroids = [graphics0, graphics1, ..., graphics40]`
   - `asteroidsData = [data0, data1, ..., data40]`
   - Mine asteroid at index 5
   - Remove graphics at index 5, remove data at index 5 → Arrays are synchronized ✅

2. **Second System (Beta Centauri):**
   - `asteroids = [graphics0, graphics1, ..., graphics39]` ← **Still has 40 items from previous system!**
   - Draw 35 new asteroids → `asteroids = [graphics0...graphics39, newGraphics0...newGraphics34]` ← **Now has 75 items!**
   - `asteroidsData = [newData0, newData1, ..., newData34]` ← Only 35 items
   - Try to mine asteroid at index 0
   - Look up `asteroidsData[0]` → Gets correct asteroid
   - Try to destroy `asteroids[0]` → Destroys wrong graphics object from previous system! ❌
   - New asteroid graphics are at indexes 40-74, not 0-34

### Solution
Clear all arrays at the start of the `create()` method before setting up the new system.

**Fixed code:**
```typescript
create() {
  console.log(`⭐ Entered ${this.starSystem.name} system`);
  
  // Clear arrays from previous system (important for scene reuse)
  this.planets = [];
  this.asteroids = [];
  this.asteroidsData = [];
  this.miningTarget = null;
  this.miningProgress = 0;
  this.miningDuration = 0;
  
  // Setup world bounds
  this.physics.world.setBounds(-3000, -3000, 6000, 6000);
  
  // ... rest of setup
}
```

### Result
✅ Arrays are **properly cleared** when entering each new system
✅ Graphics and data indexes **remain synchronized** across all systems
✅ Asteroids **properly disappear** after mining in all star systems
✅ Mining state is **reset** for each new system

---

## Files Modified

**src/scenes/StarSystemScene.ts**
- Added array clearing in `create()` method
- Added inventory save in `init()` shutdown event
- Added inventory restore in `create()` method
- Added inventory save in `returnToGalaxyMap()` method

---

## Technical Details

### Why Phaser Scenes Reuse Instances
Phaser's scene manager doesn't destroy scene instances by default when using `scene.start()`. It stops the scene and reuses the same instance when the scene is started again. This is efficient but requires proper cleanup of state.

### Why the Registry Approach Works
Phaser's registry is game-wide storage that persists across scene transitions. Unlike scene data (which is temporary), registry data remains available throughout the game's lifecycle, making it perfect for persistent player state like inventory.

### Array Index Synchronization
The fix ensures that:
- `asteroids[i]` always corresponds to `asteroidsData[i]`
- When an asteroid is destroyed, both arrays have the item removed at the same index
- When entering a new system, both arrays start fresh from index 0

---

## Testing Status

✅ **No linter errors**
✅ **No console errors**
✅ **Multi-system transitions working correctly**
✅ **Inventory persists across systems**
✅ **Asteroids disappear properly in all systems**

---

## Summary

Both bugs have been successfully fixed:

1. ✅ **Inventory Persistence**: Player's cargo bay inventory is now saved to the game registry and restored when entering any star system
2. ✅ **Asteroid Array Sync**: Arrays are properly cleared when entering new systems, ensuring asteroids disappear correctly after mining

Players can now:
- Mine resources in one system and carry them to another
- Visit multiple star systems without losing collected resources
- Mine asteroids in any system with proper visual feedback (explosion + disappearance)
- Build up their resource collection across the entire galaxy

The mining system is now fully functional across all star systems! 🚀⛏️✨
