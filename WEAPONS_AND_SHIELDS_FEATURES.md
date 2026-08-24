# Weapons and Shields System

## Overview
Complete weapons and shields combat system with accordion UI menus, targeting, firing, and damage visualization.

## Features Implemented

### 1. UI Components

#### Weapons Accordion Menu
- **Location**: Below Cargo Bay on left side of screen
- **Size**: Slightly smaller than System Type Info display width (~240px)
- **States**:
  - **Collapsed**: Dim (gray), weapons deactivated
  - **Expanded**: Bright green, weapons activated
- **Contents**:
  - 3 weapon slots displayed horizontally
  - Default phaser cannon in first slot
  - Each weapon shows:
    - Red icon for phaser type
    - Weapon name
    - Recharge progress bar at bottom

#### Shields Accordion Menu
- **Location**: Below Weapons accordion, dynamically positioned
- **Size**: Same width as Weapons accordion
- **States**:
  - **Collapsed**: Dim (gray), shields deactivated
  - **Expanded**: Bright cyan, shields activated
- **Contents**:
  - Ship diagram with centered shield zones
  - 16 shield damage zones shown in color:
    - Blue: Healthy
    - Yellow: Moderate damage (33-66%)
    - Red: Critical damage (66-100%)
  - Real-time damage visualization

#### Dynamic Layout
- When Weapons expands, Shields menu moves down automatically
- When Weapons collapses, Shields menu moves back up
- No overlapping menus
- Full button area is clickable (not just text)

### 2. Weapon System

#### Visual Range Indicators
- **Front weapons**: 60° arc, 200 units range (red translucent)
- **Back weapons**: 20° arc, 200 units range (red translucent)
- Only visible when weapons are active
- Follows ship rotation in real-time

#### Default Phaser Cannon
- **Damage**: 2 points per second
- **Volley Duration**: 1.5 seconds (3 total damage)
- **Recharge Time**: 2.5 seconds
- **Visual**: Red pulsing beam
- **Targeting**: Automatic - fires at first asteroid in weapon range
- **Firing**: Press SPACEBAR when target is in range

#### Combat Mechanics
- Targets must be in weapon range when firing starts
- If target moves out of range, beam stops
- Only one target at a time
- Real-time recharge bar shows weapon status
- Health bar appears above targeted asteroid

### 3. Shield System

#### Shield Properties
- **Total Capacity**: 100 points
- **Recharge Rate**: 2.5 points/second (only when deactivated)
- **Visualization**:
  - Blue bubble appears briefly when activated
  - Shield diagram shows damage zones
  - Ship Status bar reflects shield level

#### Damage System
- Shields absorb damage first
- When shields depleted, hull takes damage
- **Hull**: 25 points max (displays as 100%)
- Damage zones light up where hit
- Zones heal as shields recharge

#### Game Over
- Hull reaches 0 = Ship destroyed = Game Over
- Ship explosion effect and camera shake

### 4. Asteroid Combat

#### Asteroid Health
- **Health**: 6 HP per asteroid
- **Visual**: Health bar appears when targeted
- **Destruction**: 2 phaser volleys (3 damage each)
- **Explosion**: Particle burst effect at 0 HP
- **Removal**: Asteroid removed from game immediately

### 5. Warp Restrictions

#### Requirements
- **Cannot warp** with weapons active
- **Cannot warp** with shields active
- **Warning message** appears in center of screen
- Must deactivate both systems before pressing ESC

#### Warning Display
- Red text with warning icon
- 2-second auto-fade
- Clear instruction to deactivate systems

### 6. Player Ship Sprite

#### Visual
- Custom sprite: Blue/gray spaceship with red/orange accents
- Proper centering (anchor at 0.5, 0.5)
- Weapons range perfectly aligned with ship
- 48x48 display size

#### Integration
- Automatically loaded in StarSystemScene preload
- Replaces generated triangle graphic
- Maintains all physics properties

## Controls

- **SPACEBAR**: 
  - When weapons active: Fire phaser
  - When weapons inactive: Mine asteroids
- **Click Weapons accordion**: Toggle weapons on/off
- **Click Shields accordion**: Toggle shields on/off
- **ESC**: Return to galaxy map (only if weapons/shields off)

## Technical Details

### File Changes
- `src/types/game.d.ts`: Added Weapon, WeaponSlot, ShieldDamageZone interfaces
- `src/entities/PlayerShip.ts`: Added weapon/shield systems and methods
- `src/entities/Ship.ts`: Updated to use player sprite, centered origin
- `src/scenes/StarSystemScene.ts`: Added accordion UI, weapon/shield logic
- `src/systems/ProceduralGenerator.ts`: Added health to asteroids
- `public/player-ship.png`: Player ship sprite asset

### Key Methods
- `toggleWeapons()`: Activate/deactivate weapons
- `toggleShields()`: Activate/deactivate shields
- `startFiringWeapon()`: Begin weapon volley
- `updateWeaponFiring()`: Handle volley duration
- `takeDamageFromDirection()`: Apply directional shield damage
- `canWarp()`: Check if warp is allowed

## Future Enhancements

### Suggested Next Steps
1. Add enemy ships with AI
2. Additional weapon types (lasers, missiles)
3. Shield power management
4. Weapon/shield upgrades
5. Power distribution system
6. Different ammunition types
7. Targeting computer improvements
8. Multi-target weapons

## Balance Tuning

All values are easily adjustable:
- Weapon damage: `PlayerShip.weaponSlots[0].weapon.damage`
- Volley duration: `volleyDuration` property
- Recharge time: `rechargeDuration` property
- Shield capacity: `maxShields` constant
- Shield recharge: `shieldRechargeRate` property
- Hull capacity: `maxHull` constant
- Asteroid health: `ProceduralGenerator` asteroid generation
- Weapon range: `StarSystemScene.weaponRange`

## Notes

- Weapons and shields cannot be active during warp
- Mining beam only works when weapons are deactivated
- Hull displays as percentage (25 HP = 100%)
- All UI elements are fixed to screen (scrollFactor 0)
- Accordion menus remember state until system change
