# Quick Gravity Reference Card

## 🎯 Where to Adjust Settings

**File**: `src/config/gameConfig.ts`  
**Object**: `GRAVITY_CONFIG`

---

## 🚀 Common Adjustments

### Make Gravity Stronger/Weaker
```typescript
GRAVITATIONAL_CONSTANT: 2.88  // Current value

// Adjustments:
GRAVITATIONAL_CONSTANT: 3.46  // +20% stronger
GRAVITATIONAL_CONSTANT: 2.30  // -20% weaker
GRAVITATIONAL_CONSTANT: 5.00  // Very strong (testing)
GRAVITATIONAL_CONSTANT: 1.50  // Weak (hard mode)
```

### Adjust Orbit Assist (Manual Control)
```typescript
ORBIT_ASSIST: {
  ENABLED: true,              // Turn on/off orbit assist feature
  STRENGTH: 0.05,             // How strong the assist is (0.0 - 1.0)
  ACTIVATION_THRESHOLD: 10,   // Max radial velocity to activate
}

// How it works:
// - Hold P key to engage orbit assist when near a planet
// - Automatically adjusts velocity to achieve stable circular orbit
// - Release P to regain manual control

// Examples:
STRENGTH: 0.03   // Subtle assist
STRENGTH: 0.05   // Moderate assist (current)
STRENGTH: 0.10   // Strong assist (easy mode)
ENABLED: false   // Disable feature entirely
```

### Make Orbits Easier to Achieve
```typescript
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 40,     // ↑ More forgiving (default: 30)
  MIN_TANGENTIAL_VELOCITY: 40, // ↓ Lower speed needed (default: 50)
  STABLE_ORBIT_DURATION_MS: 500, // ↓ Faster detection (default: 1000)
}
```

### Make Orbits Harder (More Realistic)
```typescript
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 20,     // ↓ Stricter (default: 30)
  MIN_TANGENTIAL_VELOCITY: 70, // ↑ Higher speed needed (default: 50)
  STABLE_ORBIT_DURATION_MS: 2000, // ↑ Slower detection (default: 1000)
}
```

### Toggle Debug Console Logging
```typescript
DEBUG_LOGGING: true   // ON: Shows "🌍 Gravity: X | Nearest: Planet Y"
DEBUG_LOGGING: false  // OFF: No console output
```

---

## 📊 What Each Setting Does

| Setting | Effect | Range |
|---------|--------|-------|
| `GRAVITATIONAL_CONSTANT` | Overall gravity strength | 0.5 - 10.0 |
| `MAX_RADIAL_VELOCITY` | How circular orbit must be | 10 - 60 |
| `MIN_TANGENTIAL_VELOCITY` | Minimum speed to orbit | 15 - 100 |
| `MIN_ORBIT_RADIUS_MULTIPLIER` | Closest orbit distance | 1.5 - 5.0 |
| `MAX_ORBIT_RADIUS_MULTIPLIER` | Farthest orbit distance | 5.0 - 15.0 |
| `STABLE_ORBIT_DURATION_MS` | Delay before indicator | 0 - 3000 |
| **`ORBIT_ASSIST.ENABLED`** | **Enable orbit assist (P key)** | **true/false** |
| **`ORBIT_ASSIST.STRENGTH`** | **Assist strength when P held** | **0.0 - 1.0** |
| **`ORBIT_ASSIST.ACTIVATION_THRESHOLD`** | **Max radial velocity to activate** | **5 - 100** |

---

## 🔧 Quick Presets

Copy/paste these into `GRAVITY_CONFIG`:

### Easy Mode (Beginner Friendly)
```typescript
GRAVITATIONAL_CONSTANT: 4.0,
ORBIT_ASSIST: {
  ENABLED: true,
  STRENGTH: 0.10,  // Strong assist (hold P key)
  ACTIVATION_THRESHOLD: 20,
},
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 20,
  MIN_TANGENTIAL_VELOCITY: 10,
  MIN_ORBIT_RADIUS_MULTIPLIER: 2.0,
  MAX_ORBIT_RADIUS_MULTIPLIER: 10.0,
  STABLE_ORBIT_DURATION_MS: 500,
}
```

### Normal Mode (Current)
```typescript
GRAVITATIONAL_CONSTANT: 2.88,
ORBIT_ASSIST: {
  ENABLED: true,
  STRENGTH: 0.05,  // Moderate assist (hold P key)
  ACTIVATION_THRESHOLD: 10,
},
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 10,
  MIN_TANGENTIAL_VELOCITY: 15,
  MIN_ORBIT_RADIUS_MULTIPLIER: 2.0,
  MAX_ORBIT_RADIUS_MULTIPLIER: 8.0,
  STABLE_ORBIT_DURATION_MS: 1000,
}
```

### Hard Mode (Realistic Physics)
```typescript
GRAVITATIONAL_CONSTANT: 1.5,
ORBIT_ASSIST: {
  ENABLED: false,  // No assist feature - full manual control!
  STRENGTH: 0.0,
  ACTIVATION_THRESHOLD: 10,
},
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 5,
  MIN_TANGENTIAL_VELOCITY: 30,
  MIN_ORBIT_RADIUS_MULTIPLIER: 2.5,
  MAX_ORBIT_RADIUS_MULTIPLIER: 6.0,
  STABLE_ORBIT_DURATION_MS: 2000,
}
```

### Testing Mode (Debug Everything)
```typescript
GRAVITATIONAL_CONSTANT: 5.0,
DEBUG_LOGGING: true,
DEBUG_LOG_THRESHOLD: 5,
ORBIT_DETECTION: {
  MAX_RADIAL_VELOCITY: 100,
  MIN_TANGENTIAL_VELOCITY: 10,
  MIN_ORBIT_RADIUS_MULTIPLIER: 1.5,
  MAX_ORBIT_RADIUS_MULTIPLIER: 15.0,
  STABLE_ORBIT_DURATION_MS: 100,
}
```

---

## 💡 Tips

- **Hot Reload**: Save `gameConfig.ts` and the game updates automatically
- **Check Console**: Enable `DEBUG_LOGGING` to see gravity values
- **Test in Game**: Enter any star system and fly towards a planet
- **Orbit Assist**: Hold P key near a planet to engage automatic orbit stabilization
- **Orbit Indicator**: Shows "🛰️ STABLE ORBIT ENGAGED" (green) when P is held, or "❌ NOT IN STABLE ORBIT" (red) when released
- **Incremental Changes**: Adjust by 10-20% at a time for fine-tuning

---

## 📖 Full Documentation

See `GRAVITY_TUNING_GUIDE.md` for complete details.
