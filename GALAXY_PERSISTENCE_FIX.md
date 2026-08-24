# Galaxy Persistence Fix

## Overview
Fixed the critical bug where the galaxy state (including visited systems) was being reset every time the player returned to the Galaxy Map.

---

## 🐛 The Problem

When the player visited multiple star systems and returned to the Galaxy Map:
- "Systems Discovered" counter remained stuck at `1/75`
- Only Alpha Prime showed as bright with a name label
- All other visited systems appeared dim without names
- The galaxy appeared to "forget" which systems had been visited

### Why This Happened

Every time the `GalaxyMapScene` was created, it called:
```typescript
// Generate galaxy
this.stars = ProceduralGenerator.generateGalaxy(75);
```

This generated a **brand new galaxy** with fresh star systems, losing all the `visited` flags that had been set when the player explored systems.

### The Scene Lifecycle Issue

When a Phaser scene is stopped and restarted using `scene.start()`:
1. The scene's `create()` method runs again
2. BUT the scene instance itself is reused (not recreated)
3. However, if you regenerate data structures in `create()`, you lose all state

**Sequence of events causing the bug:**

1. **Initial Load:**
   - GalaxyMapScene creates → Generates galaxy → All systems have `visited: false` (except Alpha Prime)
   - Only Alpha Prime has `visited: true` and `discovered: true`

2. **Player Visits Beta System:**
   - Click Beta → `warpToSystem()` sets `Beta.visited = true`
   - Scene starts StarSystemScene
   - GalaxyMapScene is stopped but NOT destroyed

3. **Player Returns to Galaxy Map:**
   - Scene starts GalaxyMapScene again
   - `create()` runs → `ProceduralGenerator.generateGalaxy(75)` ← **Generates NEW galaxy!**
   - Beta's `visited: true` flag is LOST
   - Only Alpha Prime has `visited: true` again (from procedural generation)

---

## ✅ The Solution

Persist the galaxy state (stars array) in Phaser's game registry, similar to how we persist inventory and ship stats.

### Implementation

**1. Restore galaxy on scene create (or generate if first time):**

```typescript
create() {
  console.log('🌌 Galaxy Map Scene initialized');
  
  // Restore galaxy from registry if it exists, otherwise generate new one
  const savedStars = this.registry.get('galaxyStars');
  if (savedStars) {
    this.stars = savedStars;
    console.log('📍 Restored galaxy from save');
  } else {
    this.stars = ProceduralGenerator.generateGalaxy(75);
    this.registry.set('galaxyStars', this.stars);
    console.log('🌟 Generated new galaxy');
  }
  
  // Restore current location
  const savedLocation = this.registry.get('currentStarId');
  if (savedLocation) {
    this.currentStarId = savedLocation;
  }
  
  // ... rest of setup
}
```

**2. Save galaxy state before entering a system:**

```typescript
private enterStarSystem(star: StarSystem) {
  console.log(`📍 Entering ${star.name} system`);
  
  // Generate system data if not already generated
  if (!star.systemData) {
    star.systemData = ProceduralGenerator.generateSystemData(star.id, star.type);
  }
  
  // Save galaxy state before leaving
  this.registry.set('galaxyStars', this.stars);
  this.registry.set('currentStarId', this.currentStarId);
  
  // Switch to star system scene
  this.scene.start('StarSystemScene', { 
    starSystem: star,
    stars: this.stars 
  });
}
```

### Why This Works

1. **First Load:**
   - No saved galaxy in registry
   - Generate new galaxy
   - Save it to registry

2. **Player Visits Systems:**
   - Set `visited: true` on visited systems
   - Save galaxy to registry before entering each system
   - Registry now contains galaxy with correct visited flags

3. **Return to Galaxy Map:**
   - Registry has saved galaxy
   - Restore galaxy from registry
   - All visited flags are preserved! ✅

4. **Future Navigation:**
   - Each time player enters a system, galaxy is saved
   - Each time player returns, galaxy is restored
   - State is always preserved

---

## 🎯 What Gets Saved

The galaxy registry stores:
- **All 75 star systems** with their properties
- **Visited flags** for each system
- **Discovered flags** for each system  
- **Generated system data** (planets, asteroids) for visited systems
- **Current player location** (currentStarId)

---

## 🔍 Console Logging

You can now see in the browser console:
- `🌟 Generated new galaxy` - First time the game loads
- `📍 Restored galaxy from save` - When returning to Galaxy Map after visiting a system

---

## 📊 Verification

After the fix, the following now works correctly:

✅ **Systems Discovered Counter:**
- Starts at `1/75` (Alpha Prime)
- Updates to `2/75` after visiting second system
- Updates to `3/75` after visiting third system
- Continues accurately tracking up to `75/75`

✅ **Visited System Display:**
- All visited systems appear **bright**
- All visited systems show their **names**
- Unvisited systems remain **dim** without names

✅ **Persistent State:**
- Galaxy state persists between visits to the Galaxy Map
- Visited flags are never lost
- Player can track their exploration progress

---

## Files Modified

**src/scenes/GalaxyMapScene.ts**
- Modified `create()` to check for saved galaxy in registry
- Modified `create()` to restore currentStarId from registry
- Modified `enterStarSystem()` to save galaxy and location before transitioning

---

## Related Fixes

This fix works in conjunction with previous fixes:
1. **Display Logic** (from previous fix): Changed display to check `visited` instead of `discovered`
2. **Galaxy Persistence** (this fix): Save and restore the entire galaxy state

Both fixes were necessary:
- Display logic fix: Made the UI show the right property
- Persistence fix: Made sure that property's data isn't lost

---

## Testing Status

✅ **No linter errors**
✅ **No console errors**
✅ **Galaxy persists correctly**
✅ **Counter updates accurately**
✅ **Visited systems display correctly**

---

## Summary

The galaxy was being regenerated every time the player returned to the Galaxy Map, losing all exploration progress. By saving the entire galaxy state (stars array) to Phaser's game registry and restoring it on scene creation, all visited flags and system data now persist correctly.

Players can now:
- ✅ See accurate exploration progress (Systems Discovered counter)
- ✅ Identify which systems they've visited (bright with names)
- ✅ Track their journey across the galaxy
- ✅ Return to the Galaxy Map without losing progress

The galaxy now remembers where you've been! 🗺️🚀✨
