import Phaser from 'phaser';
import { GalaxyMapScene } from '../scenes/GalaxyMapScene';
import { StarSystemScene } from '../scenes/StarSystemScene';

/**
 * Planetary Gravity Configuration
 * Adjust these values to tune the gravity system behavior
 */
export const GRAVITY_CONFIG = {
  /**
   * Gravitational constant (G)
   * Higher values = stronger gravity
   * Default: 2.88 (3.6x the original 0.8)
   * 
   * Tuning guide:
   * - 0.8: Very weak gravity (original setting)
   * - 2.0: Moderate gravity, requires skill to orbit
   * - 2.88: Current setting, comfortable orbital capture
   * - 4.0+: Very strong gravity, easy orbits but hard to escape
   */
  GRAVITATIONAL_CONSTANT: 2.88,
  
  /**
   * Enable gravity debug logging
   * When true, logs gravity strength to console when > threshold
   */
  DEBUG_LOGGING: false,
  
  /**
   * Gravity strength threshold for debug logging
   * Only logs when gravity exceeds this value
   */
  DEBUG_LOG_THRESHOLD: 10,
  
  /**
   * Stable orbit detection settings
   */
  ORBIT_DETECTION: {
    /**
     * Maximum radial velocity for stable orbit (units/sec)
     * In the planet's reference frame - how fast ship is moving toward/away from planet
     */
    MAX_RADIAL_VELOCITY: 25,
    
    /**
     * Minimum tangential velocity for stable orbit (units/sec)
     * In the planet's reference frame - ship must be orbiting around the planet
     */
    MIN_TANGENTIAL_VELOCITY: 10,
    
    /**
     * Minimum altitude above planet surface for orbit detection (units)
     * Ship must be at least this far from planet surface
     */
    MIN_ORBIT_ALTITUDE: 10,
    
    /**
     * Maximum altitude above planet surface for orbit detection (units)
     * Auto-capture only kicks in within this distance from planet surface
     * Set to 100-120 for tight orbital capture zone
     */
    MAX_ORBIT_ALTITUDE: 120,
    
    /**
     * How long ship must maintain stable orbit before showing indicator (milliseconds)
     */
    STABLE_ORBIT_DURATION_MS: 500,
  },
  
  /**
   * Orbit Assist - Manual orbit stabilization (hold P key)
   */
  ORBIT_ASSIST: {
    /**
     * Enable orbit assist feature
     * When true, holding P key will stabilize ship into circular orbit
     */
    ENABLED: true,
    
    /**
     * Strength of orbit assist (0.0 - 1.0)
     * 0.0 = no assist, 1.0 = instant lock
     * 0.5 = fast, responsive orbital capture (quickly matches planet + adds orbit)
     */
    STRENGTH: 0.5,
    
    /**
     * Legacy parameter - no longer used but kept for compatibility
     */
    ACTIVATION_THRESHOLD: 40,
  },
  
  /**
   * Auto Capture - Automatically stabilizes orbit when conditions are met
   * No button press required - kicks in when ship enters orbital range
   */
  AUTO_CAPTURE: {
    /**
     * Enable automatic orbit capture
     */
    ENABLED: true,
    
    /**
     * How close ship must be to ideal orbital conditions to trigger auto-capture
     * Ship must have radial velocity below this to trigger auto-capture
     */
    RADIAL_VELOCITY_TRIGGER: 40,
    
    /**
     * Strength of auto-capture (0.0 - 1.0)
     * Lower than manual assist for gentler, more gradual correction
     */
    STRENGTH: 0.08,
  },
};

export const gameConfig: Phaser.Types.Core.GameConfig = {
  // CANVAS renderer (instead of WebGL) so the new weapon scripts can use
  // native `canvas.getContext('2d')` for rotated gradients, dashed lines, etc.
  // Graceful null-guards in those scripts keep the game running even if
  // something forces WebGL later, but the visuals are authored for 2D canvas.
  type: Phaser.CANVAS,
  width: 1280,
  height: 720,
  parent: 'game-container',
  backgroundColor: '#000000',
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scene: [GalaxyMapScene, StarSystemScene],
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    pixelArt: false,
    antialias: true,
  },
};
