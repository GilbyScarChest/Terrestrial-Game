/**
 * World angle (radians) of the ship's nose / forward firing axis.
 * Matches NPCShip.isTargetInWeaponArc: sprite rotation with tip toward +Y uses
 * `rotation - π/2` as the forward vector in world space.
 */
export function shipForwardAngle(owner: { rotation?: number }): number {
  if (owner && typeof owner.rotation === 'number') {
    return owner.rotation - Math.PI / 2;
  }
  return -Math.PI / 2;
}
