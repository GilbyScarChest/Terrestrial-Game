# Gravity System Tuning Guide

## Quick Reference

All gravity settings are centralized in `src/config/gameConfig.ts` in the `GRAVITY_CONFIG` object.

## Configuration Variables

### Main Gravity Settings

#### `GRAVITATIONAL_CONSTANT` (default: 2.88)
The primary tuning parameter for gravity strength.

```typescript
GRAVITATIONAL_CONSTANT: 2.88
```

**Effect**: Controls how strongly planets pull on the ship.
- **Formula**: Force = G × Mass / Distance²
- **Range**: 0.1 - 10.0 (recommended)
- **Tuning**:
  - `< 1.0`: Very weak gravity, difficult to orbit
  - `1.0 - 2.0`: Moderate gravity, requires skill
  - `2.0 - 3.0`: Comfortable gravity (current range)
  - `3.0 - 5.0`: Strong gravity, easy orbits
  - `> 5.0`: Very strong, may be hard to escape

**Example adjustments**:
```typescript
GRAVITATIONAL_CONSTANT: 3.5   // 20% stronger
GRAVITATIONAL_CONSTANT: 2.3   // 20% weaker
GRAVITATIONAL_CONSTANT: 5.0   // Very strong for testing
```

---

### Debug Settings

#### `DEBUG_LOGGING` (default: true)
Enable/disable console logging for gravity strength.

```typescript
DEBUG_LOGGING: true
```

**Effect**: When enabled, logs gravity information to console:
```
🌍 Gravity: 45.2 | Nearest: Planet B (856 units)
```

**Usage**:
- Set to `true` during development/testing
- Set to `false` for production/release

#### `DEBUG_LOG_THRESHOLD` (default: 10)
Minimum gravity strength required to trigger logging.

```typescript
DEBUG_LOG_THRESHOLD: 10
```

**Effect**: Only logs when gravity exceeds this value (prevents spam).
- Lower values = more frequent logs
- Higher values = only logs when very close to planets

---

### Orbit Detection Settings

These settings control when the "Stable Orbit Achieved" indicator appears.

#### `MAX_RADIAL_VELOCITY` (default: 30)
Maximum velocity towards/away from planet for stable orbit.

```typescript
MAX_RADIAL_VELOCITY: 30
```

**Effect**: How much "wobble" is allowed in an orbit.
- Lower values = stricter orbit detection (must be very circular)
- Higher values = more forgiving (elliptical orbits count)

**Tuning guide**:
- `10-20`: Very strict, only near-perfect circular orbits
- `20-40`: Moderate, allows some elliptical orbits
- `40+`: Lenient, highly elliptical orbits count

#### `MIN_TANGENTIAL_VELOCITY` (default: 50)
Minimum sideways velocity required for orbit.

```typescript
MIN_TANGENTIAL_VELOCITY: 50
```

**Effect**: Ship must be moving perpendicular to the planet.
- Lower values = easier to achieve "orbit" status
- Higher values = must be moving faster to count

**Tuning guide**:
- `< 30`: Very lenient, slow orbits count
- `30-70`: Moderate speed required
- `> 70`: Must be moving fast to count as orbit

#### `MIN_ORBIT_RADIUS_MULTIPLIER` (default: 2.0)
Minimum distance from planet (as multiple of planet radius).

```typescript
MIN_ORBIT_RADIUS_MULTIPLIER: 2.0
```

**Effect**: How close you can orbit.
- `1.5`: Very close orbits (may crash into planet)
- `2.0-3.0`: Comfortable range (current)
- `> 3.0`: Must orbit far from planet

#### `MAX_ORBIT_RADIUS_MULTIPLIER` (default: 8.0)
Maximum distance from planet (as multiple of planet radius).

```typescript
MAX_ORBIT_RADIUS_MULTIPLIER: 8.0
```

**Effect**: How far away an orbit can be detected.
- `< 5.0`: Only close orbits count
- `5.0-10.0`: Normal range (current)
- `> 10.0`: Very distant orbits count

#### `STABLE_ORBIT_DURATION_MS` (default: 1000)
How long ship must maintain orbit before indicator shows (milliseconds).

```typescript
STABLE_ORBIT_DURATION_MS: 1000  // 1 second
```

**Effect**: Delay before "Stable Orbit Achieved" appears.
- `0`: Instant (may flicker)
- `500-1500`: Good balance (current)
- `> 2000`: Long delay, but very stable

---

## Common Tuning Scenarios

### Making Orbits Easier
```typescript
GRAVITATIONAL_CONSTANT: 3.5,  // Increase gravity by 20%
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 40,    // More forgiving wobble
  MIN_TANGENTIAL_VELOCITY: 40, // Lower speed requirement
  // ... other settings
}
```

### Making Orbits Harder (More Realistic)
```typescript
GRAVITATIONAL_CONSTANT: 2.0,  // Decrease gravity
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 20,    // Stricter circular requirement
  MIN_TANGENTIAL_VELOCITY: 70, // Higher speed requirement
  // ... other settings
}
```

### For Testing/Development
```typescript
GRAVITATIONAL_CONSTANT: 5.0,  // Very strong for easy testing
DEBUG_LOGGING: true,           // See all gravity info
DEBUG_LOG_THRESHOLD: 5,        // Log more frequently
ORBIT_DETECTION: {
  STABLE_ORBIT_DURATION_MS: 500, // Quick feedback
  // ... other settings
}
```

### For Production/Release
```typescript
DEBUG_LOGGING: false,  // Disable console logs
// ... other tuned settings
```

---

## How to Tune

### Step 1: Adjust Main Gravity
1. Open `src/config/gameConfig.ts`
2. Modify `GRAVITATIONAL_CONSTANT`
3. Save (hot-reload will update the game)
4. Test in-game

### Step 2: Fine-tune Orbit Detection
1. Adjust `MAX_RADIAL_VELOCITY` and `MIN_TANGENTIAL_VELOCITY`
2. Test if orbit indicator appears when expected
3. Iterate until it feels right

### Step 3: Disable Debug Logging
1. Set `DEBUG_LOGGING: false` when satisfied
2. Or leave it on for player debugging!

---

## Planet Mass Calculation

Planet mass is calculated automatically based on:
```typescript
mass = (radius / 100)³ × typeMultiplier × 50000

Type multipliers:
- Gas Giants: 2.0x
- Rocky/Desert: 1.0x
- Ice: 0.8x
```

**To modify**: Edit `src/systems/ProceduralGenerator.ts`

---

## Future Feature Ideas

Using this configurable gravity system, you could add:

1. **Gravity Wells Visualization**: Draw contour lines showing gravity strength
2. **Orbital Trajectory Prediction**: Show where ship will go
3. **Slingshot Maneuvers**: Bonus speed from gravity assists
4. **Landing Mechanics**: Special behavior when very close to planet
5. **Different Gravity Per System**: Stars could modify planetary gravity
6. **Gravity-Based Puzzles**: Navigate through complex gravity fields
7. **Fuel Efficiency**: Less fuel consumed when in orbit
8. **Science Mode**: Measure planetary mass by observing orbit

---

## Technical Notes

### How Gravity is Applied
```typescript
// Each frame in StarSystemScene.update():
1. Calculate distance to each planet
2. Compute gravity force: F = G × M / r²
3. Add to ship's acceleration (doesn't replace thrust)
4. Phaser physics engine integrates velocity
```

### Orbit Detection Algorithm
```typescript
1. Find nearest planet within orbital range
2. Decompose velocity into radial and tangential components
3. Check if radial velocity is low (not moving towards/away)
4. Check if tangential velocity is sufficient (moving sideways)
5. Maintain conditions for STABLE_ORBIT_DURATION_MS
6. Show indicator when stable
```

### Performance
- Gravity calculated every frame for all planets
- O(n) complexity where n = number of planets (typically 1-5)
- Orbit detection only for nearest planet
- No performance concerns for typical systems

---

## Version History

- **v1.0**: Initial implementation (G = 0.8)
- **v1.1**: Increased to G = 2.0, slowed planet orbits 50%
- **v1.2**: Increased to G = 2.4 (+20%)
- **v1.3**: Increased to G = 2.88 (+20%), added stable orbit detection
- **v1.4**: Refactored to configurable system with exported constants

---

## Questions?

All configuration is in: `src/config/gameConfig.ts`
Implementation logic in: `src/scenes/StarSystemScene.ts`
Planet generation in: `src/systems/ProceduralGenerator.ts`
