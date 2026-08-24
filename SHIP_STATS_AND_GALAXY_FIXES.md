# Ship Stats Persistence & Galaxy Tracking Fixes

## Overview
Fixed two critical bugs related to ship stats persistence and galaxy exploration tracking.

---

## 🐛 Bug 1: Ship Stats Resetting Between Systems

### Problem
When the player traveled between star systems, the ship's Hull, Shields, and Fuel values were resetting to their default values (100%, 100%, 100%). This meant:
- If the player's ship was damaged (hull at 50%), it would be fully repaired when entering a new system
- If the player used fuel flying around (fuel at 30%), it would be refilled when entering a new system
- Players couldn't experience the consequence of taking damage or using resources across their journey

### Root Cause
Similar to the inventory bug, every time a `PlayerShip` was created in a new system, it initialized with default values from the `Ship` base class:

```typescript
export class Ship extends Phaser.Physics.Arcade.Sprite {
  // Ship status
  public hull: number = 100;
  public shields: number = 100;
  public fuel: number = 100;
  // ...
}
```

The inventory was being saved/restored, but hull, shields, and fuel were not.

### Solution
Extended the persistence system to include hull, shields, and fuel using Phaser's game registry.

**1. Save stats when leaving a system:**

```typescript
private returnToGalaxyMap() {
  console.log('📍 Returning to galaxy map');
  
  // Save inventory and ship stats to registry before leaving
  this.registry.set('playerInventory', this.playerShip.inventory);
  this.registry.set('playerHull', this.playerShip.hull);
  this.registry.set('playerShields', this.playerShip.shields);
  this.registry.set('playerFuel', this.playerShip.fuel);
  
  this.scene.start('GalaxyMapScene');
}
```

**2. Save stats on scene shutdown (safety measure):**

```typescript
// Save inventory and ship stats when scene shuts down (safety measure)
this.events.once('shutdown', () => {
  if (this.playerShip) {
    this.registry.set('playerInventory', this.playerShip.inventory);
    this.registry.set('playerHull', this.playerShip.hull);
    this.registry.set('playerShields', this.playerShip.shields);
    this.registry.set('playerFuel', this.playerShip.fuel);
  }
});
```

**3. Restore stats when entering a system:**

```typescript
// Restore ship stats (hull, shields, fuel) from registry if they exist
const savedHull = this.registry.get('playerHull');
const savedShields = this.registry.get('playerShields');
const savedFuel = this.registry.get('playerFuel');
if (savedHull !== undefined) {
  this.playerShip.hull = savedHull;
}
if (savedShields !== undefined) {
  this.playerShip.shields = savedShields;
}
if (savedFuel !== undefined) {
  this.playerShip.fuel = savedFuel;
}
```

### Result
✅ **Hull** persists across all star systems
✅ **Shields** persist across all star systems
✅ **Fuel** persists across all star systems
✅ Players must manage their resources carefully throughout their journey
✅ Damage taken in one system carries over to the next
✅ Fuel consumption affects long-term exploration strategy

---

## 🐛 Bug 2: Systems Discovered Count Stuck at 1/75

### Problem
No matter how many star systems the player visited, the "Systems Discovered" counter in the Galaxy Map always displayed `1/75`. Additionally:
- Only Alpha Prime (the starting system) was shown as bright with its name displayed
- Other visited systems remained dim without their names
- Players couldn't see which systems they had already explored

### Root Cause
The code was tracking two different properties on star systems:
- `discovered`: Meant to indicate if a system was "known" to the player
- `visited`: Meant to indicate if the player had actually traveled to the system

However, the display logic was checking the wrong property:

**Incorrect logic in `drawStars()`:**
```typescript
// Draw star - using discovered instead of visited
graphics.fillStyle(color, star.discovered ? 1.0 : 0.4);

// Draw star name if discovered - using discovered instead of visited
if (star.discovered) {
  const text = this.add.text(...);
}
```

**Incorrect logic in `getInfoText()`:**
```typescript
// Counting discovered instead of visited
`Systems Discovered: ${this.stars.filter(s => s.discovered).length}/${this.stars.length}`
```

Only the first system (Alpha Prime) had both `discovered: true` and `visited: true` from the procedural generation. When players visited new systems, they were marked as `visited: true` via `warpToSystem()`:

```typescript
private warpToSystem(star: StarSystem) {
  // Mark as discovered and visited
  star.discovered = true;
  star.visited = true;  // ← This was being set correctly
  // ...
}
```

But the display was checking `discovered`, which only Alpha Prime had initially.

### Solution
Changed all display logic to check `visited` instead of `discovered`:

**1. Fixed the Systems Discovered counter:**

```typescript
// Changed from s.discovered to s.visited
`Systems Discovered: ${this.stars.filter(s => s.visited).length}/${this.stars.length}`
```

**2. Fixed star brightness:**

```typescript
// Draw star - brighter if visited (changed from discovered)
graphics.fillStyle(color, star.visited ? 1.0 : 0.4);
```

**3. Fixed name display:**

```typescript
// Draw star name if visited (changed from discovered)
if (star.visited) {
  const text = this.add.text(star.position.x, star.position.y + size + 15, star.name, {
    fontSize: '24px',
    color: '#ffffff',
    stroke: '#000000',
    strokeThickness: 4,
  });
  text.setOrigin(0.5);
  this.uiCamera.ignore(text);
}
```

### Result
✅ **Systems Discovered** counter now accurately tracks visited systems (1/75, 2/75, 3/75, etc.)
✅ **Visited systems** appear bright instead of dim
✅ **System names** are displayed for all visited systems
✅ Players can **easily see** which systems they've explored
✅ **Unvisited systems** remain dim without names, maintaining mystery
✅ **Exploration progress** is clearly visible at a glance

---

## Visual Comparison

### Before Fix:
- Systems Discovered: Always "1/75"
- Only Alpha Prime bright with name
- Other visited systems: dim, no name
- No way to track exploration progress

### After Fix:
- Systems Discovered: Accurately counts (1/75, 2/75, 3/75...)
- All visited systems: **bright with names displayed**
- Unvisited systems: dim without names
- Clear visual feedback for exploration

---

## Files Modified

**src/scenes/StarSystemScene.ts**
- Added hull, shields, fuel save in `init()` shutdown event
- Added hull, shields, fuel restore in `create()` method
- Added hull, shields, fuel save in `returnToGalaxyMap()` method

**src/scenes/GalaxyMapScene.ts**
- Changed Systems Discovered counter to use `visited` filter
- Changed star brightness to check `visited` property
- Changed star name display to check `visited` property

---

## Semantic Note: `discovered` vs `visited`

The codebase has two related properties:
- **`discovered`**: Could be used in future for systems the player "knows about" but hasn't visited (through rumors, maps, etc.)
- **`visited`**: Definitively means the player has physically traveled to this system

For now, both are set to `true` when warping to a system. The display correctly uses `visited` to show actual exploration progress.

---

## Testing Status

✅ **No linter errors**
✅ **No console errors**
✅ **Ship stats persist correctly**
✅ **Systems counter updates accurately**
✅ **Visited systems display correctly**

---

## Summary

Both bugs have been successfully fixed:

1. ✅ **Ship Stats Persistence**: Hull, Shields, and Fuel now persist across all star systems, requiring players to manage their resources carefully throughout their journey

2. ✅ **Galaxy Tracking**: Systems Discovered counter accurately tracks visited systems, and all visited systems are displayed as bright with their names shown

Players now have:
- Persistent ship condition requiring resource management
- Clear visual feedback of exploration progress
- Accurate tracking of visited systems
- Bright, named stars for explored systems
- Dim, unnamed stars for unexplored systems (maintaining mystery)

The game now properly tracks and displays the player's journey across the galaxy! 🚀🗺️✨
