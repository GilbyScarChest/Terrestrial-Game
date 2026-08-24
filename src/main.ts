import Phaser from 'phaser';
import { gameConfig } from './config/gameConfig';
import { runAllControlTests } from './tests/controls.test';

// Initialize the game
const game = new Phaser.Game(gameConfig);

// Make game accessible globally for debugging
(window as any).game = game;

console.log('🚀 Terrestrial - Starship Simulator initialized');

// Run control tests after a short delay to ensure game is initialized
setTimeout(() => {
  console.log('\n🧪 Running control system tests...');
  runAllControlTests();
}, 1000);
