# Planetary Gravity Feature

## Overview
Added realistic planetary gravity to the game that creates orbital mechanics. Planets now exert gravitational pull on your ship based on their mass and distance.

## Implementation Details

### Physics Model
- **Gravitational Force**: F = G × M / r²
- **G (Gravitational Constant)**: 2.88 (tuned for optimal orbital capture)
- **Planet Mass**: Calculated based on radius³ × type multiplier
  - Gas Giants: 2x mass multiplier
  - Rocky/Desert: 1x mass multiplier
  - Ice: 0.8x mass multiplier
- **Planet Orbital Speed**: 50% slower than previous version for easier matching

### How Orbital Mechanics Work

1. **Approaching a Planet**: As you get closer, gravity increases (inverse square law)
2. **Stable Orbit**: If you match the planet's tangential velocity at a specific radius, you'll enter a stable orbit
3. **Escaping**: Thrust away from the planet with enough force to overcome gravity

### Testing the Feature

#### Method 1: Manual Navigation
1. Start the game: `npm run dev`
2. Navigate to http://localhost:3000
3. Press `Enter` to enter the Alpha Prime system
4. Use `W` to thrust forward continuously
5. Navigate towards where planets orbit (1600-5200 units from center)
6. Watch the console - when gravity > 10, you'll see: `🌍 Gravity: [strength] | Nearest: [Planet Name] ([distance] units)`

#### Method 2: Autopilot Navigation (Faster)
1. Enter a star system
2. Click the "⚙ MANUAL" button to toggle autopilot mode
3. Click a location far from the center (planets orbit at 1600+ units)
4. Your ship will automatically navigate there
5. If you click near a planet's orbital path, you'll encounter it

#### Testing Orbital Capture
1. Navigate close to a planet (within ~500 units)
2. Match your velocity vector perpendicular to the direction towards the planet
3. Your ship should begin curving around the planet
4. If velocity is right, you'll enter a stable orbit
5. To escape: Thrust away from the planet (any direction with enough speed)

### Planet Orbital Distances
- Planet A: ~1600 units from star
- Planet B: ~2800 units from star
- Planet C: ~4000 units from star
- Planet D: ~5200 units from star

### Console Debugging
The gravity system logs to console when gravity force exceeds 10:
```
🌍 Gravity: 45.2 | Nearest: Planet B (856 units)
```

This helps you know when you're close enough to experience significant gravitational effects.

### Expected Behavior

**Strong Gravity Zone** (< 300 units from planet):
- Ship will be strongly pulled toward the planet
- Difficult to escape without continuous thrust
- Easy to crash into planet if not careful

**Orbital Zone** (300-800 units from planet):
- Moderate gravitational pull
- Ideal for establishing stable orbits
- Match tangential velocity to orbit

**Weak Gravity Zone** (> 800 units from planet):
- Slight gravitational influence
- Easy to escape
- Trajectory slightly curved

### Tips for Testing Orbits

1. **Approach at an angle**: Don't fly directly at the planet
2. **Match orbital speed**: The closer you are, the faster you need to go tangentially
3. **Watch your speed indicator**: Adjust thrust to maintain stable orbit
4. **Use manual controls**: More precise than autopilot for orbiting

### Tuning Parameters

**All gravity settings are now centralized in `src/config/gameConfig.ts`!**

See `GRAVITY_TUNING_GUIDE.md` for complete documentation.

Quick adjustments:
```typescript
// In src/config/gameConfig.ts
export const GRAVITY_CONFIG = {
  GRAVITATIONAL_CONSTANT: 2.88,  // Adjust this value
  DEBUG_LOGGING: true,            // Enable/disable console logs
  ORBIT_DETECTION: {
    MAX_RADIAL_VELOCITY: 30,      // Orbit tolerance
    MIN_TANGENTIAL_VELOCITY: 50,  // Minimum speed for orbit
    // ... more settings
  }
};
```

Current tuning (v1.4):
- **G = 2.88**: Optimally tuned gravity for comfortable orbital capture (3.6x original strength)
- **Orbit speed = 0.075x**: Planets orbit 50% slower, making velocity matching easier
- **Configurable system**: All settings exported for easy adjustment
- **Stable orbit detection**: HUD indicator shows when in stable orbit

### Code Changes

**Files Modified:**
- `src/types/game.d.ts` - Added `mass` property to Planet interface
- `src/systems/ProceduralGenerator.ts` - Calculate planet mass based on size and type
- `src/scenes/StarSystemScene.ts` - Implement gravitational force calculation and application

**New Functionality:**
- `applyPlanetaryGravity()` - Calculates and applies gravitational acceleration from all planets
- Mass-based gravity - Larger planets have stronger gravity
- Type-based gravity - Gas giants are heavier than rocky planets
- Console logging for testing

## Recent Additions (v1.4)

✅ **Configurable Gravity System**
- All settings exported to `src/config/gameConfig.ts`
- Easy adjustment without touching game logic
- See `GRAVITY_TUNING_GUIDE.md` for full documentation

✅ **Stable Orbit Detection**
- HUD indicator shows "🛰️ STABLE ORBIT" when achieved
- Displays planet name and type
- Pulsing animation for visual feedback
- Configurable detection parameters

## Future Enhancements

- Visual indicator showing gravity strength/direction
- Orbital trajectory prediction lines
- Planet collision detection with landing mechanics
- Gravity wells visualization
- Slingshot maneuvers for faster travel
- Fuel efficiency bonuses when in stable orbit
