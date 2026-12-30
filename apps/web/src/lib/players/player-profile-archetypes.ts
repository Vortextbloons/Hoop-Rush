import type { SimulationTendencies } from '@hoop-rush/data-contracts';
import type { PlayerProfileTrait } from './player-profile-constants.ts';
import type { TraitContext } from './player-profile-traits.ts';

export function defaultSlotForPositions(
  positions: readonly string[],
  heightInches: number | null = null,
): string {
  if (positions.length === 0) return 'PG';
  if (positions.length === 1) return positions[0] ?? 'PG';

  // The catalog keeps playable positions sorted, not primary-first, so use size
  // to separate a 7-footer with wing eligibility from an actual wing.
  if (heightInches !== null) {
    const hasBig = positions.includes('PF') || positions.includes('C');
    if (positions.includes('C') && heightInches >= 80) return 'C';
    if (positions.includes('PG') && !hasBig && heightInches <= 81) return 'PG';
    if (positions.includes('SG') && !hasBig && heightInches <= 78) return 'SG';
    if (positions.includes('PF') && heightInches >= 82) return 'PF';
    if (
      positions.includes('PF') &&
      heightInches >= 81 &&
      !positions.includes('PG') &&
      !positions.includes('SG')
    ) {
      return 'PF';
    }
    if (positions.includes('SF') && heightInches >= 77) return 'SF';
    if (positions.includes('SG') && heightInches >= 74) return 'SG';
    if (positions.includes('PF')) return 'PF';
    if (positions.includes('C')) return 'C';
  }

  if (
    positions.includes('PG') &&
    !positions.includes('SF') &&
    !positions.includes('PF') &&
    !positions.includes('C')
  ) {
    return 'PG';
  }
  if (
    positions.includes('SG') &&
    !positions.includes('SF') &&
    !positions.includes('PF') &&
    !positions.includes('C')
  ) {
    return 'SG';
  }
  if (
    positions.includes('C') &&
    !positions.includes('SF') &&
    !positions.includes('SG') &&
    !positions.includes('PG')
  ) {
    return 'C';
  }
  if (
    positions.includes('PF') &&
    !positions.includes('SF') &&
    !positions.includes('SG') &&
    !positions.includes('PG')
  ) {
    return 'PF';
  }
  if (positions.includes('SF')) {
    return 'SF';
  }
  return positions[0] ?? 'PG';
}

/** Scoring-first labels a high-usage player should get over a near-equal stopper label. */
const SCORING_ARCHETYPES = new Set([
  'Point forward',
  'Playmaking big',
  'Scoring big',
  'Scoring guard',
  'Scoring wing',
  'Shot creator',
  'Shot-creating wing',
  'Two-way anchor',
  'Two-way big',
  'Two-way guard',
]);
/**
 * Single-trait labels describe a specialist. They keep their identity when they
 * are the only elite skill, but a nearly-equal two-trait profile is the better
 * description, so nudge the specialists down when a combo is close.
 */
const SPECIALIST_LABEL_DISCOUNT = 0.92;
const SPECIALIST_LABELS = new Set([
  'Connector',
  'Floor spacer',
  'Glass specialist',
  'Post hub',
  'Rim runner',
  'Slashing guard',
  'Slashing wing',
  'Stretch big',
  'Wing stopper',
]);

/**
 * Picks the archetype backed by the strongest evidence rather than the first
 * fixed rule that matches. A guard with elite steals and passing should not be
 * labelled a scorer just because one usage marker also fired.
 */
export function archetypeOf(
  allStrengths: readonly PlayerProfileTrait[],
  allWeaknesses: readonly PlayerProfileTrait[],
  positions: readonly string[],
  tendencies: Readonly<SimulationTendencies>,
  context: TraitContext,
  slot?: string | null,
  heightInches: number | null = null,
): string {
  const labels = new Set([...allStrengths, ...allWeaknesses].map((trait) => trait.label));
  const has = (label: string) => labels.has(label);
  const strengthOf = (label: string): number =>
    allStrengths.find((trait) => trait.label === label)?.percentile ?? 0;
  /** Mean percentile across the traits that define the archetype. */
  const evidence = (...required: readonly string[]): number => {
    if (!required.every(has)) return 0;
    return required.reduce((sum, label) => sum + strengthOf(label), 0) / required.length;
  };

  const effectiveSlot =
    slot && slot.length > 0 ? slot : defaultSlotForPositions(positions, heightInches);
  const isGuard = effectiveSlot === 'PG' || effectiveSlot === 'SG';
  const isBig = effectiveSlot === 'C' || effectiveSlot === 'PF';
  const isCenter = effectiveSlot === 'C';
  // A big with SF eligibility can still read as a point forward.
  const hasWing = effectiveSlot === 'SF' || positions.includes('SF');
  const shootsIt = has('Unlimited range') || has('High-volume shooter') || has('Floor spacer');

  const candidates: { label: string; score: number }[] = [];

  if (has('Unlimited range')) {
    candidates.push({
      label: isGuard ? 'Gravity shooter' : isBig ? 'Shooting big' : 'Shooting wing',
      score: evidence('Unlimited range'),
    });
  }
  if (isGuard) {
    if (has('Perimeter stopper') && has('High-usage engine')) {
      candidates.push({
        label: 'Two-way guard',
        score: evidence('Perimeter stopper', 'High-usage engine'),
      });
    } else if (has('Perimeter stopper') && (has('Floor spacer') || has('High-volume shooter'))) {
      candidates.push({
        label: '3-and-D guard',
        score: evidence(
          'Perimeter stopper',
          has('High-volume shooter') ? 'High-volume shooter' : 'Floor spacer',
        ),
      });
    } else if (has('Perimeter stopper') && has('Perimeter pickpocket')) {
      candidates.push({
        label: 'Defensive guard',
        score: evidence('Perimeter pickpocket', 'Perimeter stopper'),
      });
    } else if (has('Perimeter pickpocket')) {
      candidates.push({
        label: 'Defensive guard',
        score: strengthOf('Perimeter pickpocket') * 0.85,
      });
    }
    candidates.push({ label: 'Creator', score: evidence('Table-setting passer') });
    if (has('Pick-and-roll maestro') && has('Table-setting passer')) {
      candidates.push({
        label: 'Pick-and-roll maestro',
        score: evidence('Pick-and-roll maestro', 'Table-setting passer'),
      });
    } else if (has('Pick-and-roll maestro') && context.rating('passing') >= 0.75) {
      candidates.push({
        label: 'Pick-and-roll maestro',
        score: strengthOf('Pick-and-roll maestro') * 0.88,
      });
    }
    if (has('Midrange maestro') && (has('Isolation scorer') || has('High-usage engine'))) {
      candidates.push({
        label: 'Shot creator',
        score: evidence(
          'Midrange maestro',
          has('Isolation scorer') ? 'Isolation scorer' : 'High-usage engine',
        ),
      });
    }
    if (has('High-usage engine') && has('High-volume shooter') && !has('Perimeter stopper')) {
      candidates.push({
        label: 'Microwave scorer',
        score: evidence('High-usage engine', 'High-volume shooter'),
      });
    }
    candidates.push({
      label: 'Scoring guard',
      score: evidence('High-usage engine', 'Isolation scorer'),
    });
    if (has('Isolation scorer')) {
      candidates.push({
        label: 'Scoring guard',
        score: strengthOf('Isolation scorer') * 0.9,
      });
    }
    candidates.push({ label: 'Slashing guard', score: evidence('Downhill driver') });
    if (has('Transition weapon') && (has('Downhill driver') || has('Rim finisher'))) {
      candidates.push({
        label: 'Transition spark',
        score: evidence(
          'Transition weapon',
          has('Downhill driver') ? 'Downhill driver' : 'Rim finisher',
        ),
      });
    }
    if (shootsIt) {
      candidates.push({
        label: 'Floor spacer',
        score: Math.max(strengthOf('High-volume shooter'), strengthOf('Floor spacer')),
      });
    }
  } else if (isBig) {
    if (has('Table-setting passer')) {
      const playmakingPartner = has('High-usage engine')
        ? 'High-usage engine'
        : has('Post scorer')
          ? 'Post scorer'
          : has('Pick-and-roll maestro')
            ? 'Pick-and-roll maestro'
            : null;
      if (playmakingPartner !== null) {
        candidates.push({
          label: hasWing && !isCenter ? 'Point forward' : 'Playmaking big',
          score: evidence('Table-setting passer', playmakingPartner),
        });
      } else {
        candidates.push({ label: 'Connector', score: evidence('Table-setting passer') });
      }
    }
    if (has('Rim protector')) {
      const anchorScoring = has('Post scorer')
        ? 'Post scorer'
        : has('High-usage engine')
          ? 'High-usage engine'
          : has('Isolation scorer')
            ? 'Isolation scorer'
            : null;
      if (anchorScoring !== null) {
        candidates.push({
          label: 'Two-way anchor',
          score: evidence('Rim protector', anchorScoring),
        });
      } else if (has('Owns the glass')) {
        candidates.push({
          label: 'Anchor big',
          score: evidence('Rim protector', 'Owns the glass'),
        });
      } else if (has('High-volume shooter') || has('Floor spacer')) {
        candidates.push({
          label: '3-and-D big',
          score: evidence(
            'Rim protector',
            has('High-volume shooter') ? 'High-volume shooter' : 'Floor spacer',
          ),
        });
      } else {
        candidates.push({
          label: 'Anchor big',
          score: strengthOf('Rim protector') * 0.9,
        });
      }
    }
    if (has('Perimeter stopper')) {
      const wingPartner = has('Rim protector')
        ? 'Rim protector'
        : has('High-usage engine')
          ? 'High-usage engine'
          : has('Owns the glass')
            ? 'Owns the glass'
            : null;
      if (wingPartner !== null) {
        candidates.push({
          label: 'Two-way big',
          score: evidence('Perimeter stopper', wingPartner),
        });
      }
    }
    const bigScoring = has('Isolation scorer')
      ? 'Isolation scorer'
      : has('Pick-and-roll maestro')
        ? 'Pick-and-roll maestro'
        : null;
    if (bigScoring !== null && has('High-usage engine')) {
      candidates.push({
        label: 'Scoring big',
        score: evidence(bigScoring, 'High-usage engine'),
      });
    }
    if (has('Pick-and-roll maestro') && (has('Downhill driver') || has('Post scorer'))) {
      candidates.push({
        label: 'Scoring big',
        score: evidence(
          'Pick-and-roll maestro',
          has('Downhill driver') ? 'Downhill driver' : 'Post scorer',
        ),
      });
    }
    if (has('Paint enforcer') && (has('Owns the glass') || has('Strong upper body'))) {
      candidates.push({
        label: 'Paint enforcer',
        score: evidence(
          'Paint enforcer',
          has('Owns the glass') ? 'Owns the glass' : 'Strong upper body',
        ),
      });
    }
    candidates.push({ label: 'Interior force', score: evidence('Post scorer', 'Owns the glass') });
    if (has('Post scorer') && !has('Owns the glass') && !has('Rim protector')) {
      candidates.push({ label: 'Post hub', score: evidence('Post scorer') });
    }
    candidates.push({ label: 'Glass specialist', score: evidence('Owns the glass') });
    if (has('Roll-man threat') && has('Rim finisher')) {
      candidates.push({
        label: 'Roll-and-finish big',
        score: evidence('Roll-man threat', 'Rim finisher'),
      });
    }
    if (has('Rim finisher') && !has('Post scorer')) {
      candidates.push({ label: 'Rim runner', score: evidence('Rim finisher') });
    }
    if (shootsIt) {
      candidates.push({
        label: 'Stretch big',
        score: Math.max(strengthOf('High-volume shooter'), strengthOf('Floor spacer')),
      });
    }
  } else {
    if (has('Table-setting passer')) {
      if (has('High-usage engine')) {
        candidates.push({
          label: 'Point forward',
          score: evidence('Table-setting passer', 'High-usage engine'),
        });
      } else {
        candidates.push({ label: 'Connector', score: evidence('Table-setting passer') });
      }
    }
    const wingDefense = has('Perimeter stopper')
      ? 'Perimeter stopper'
      : has('Perimeter pickpocket')
        ? 'Perimeter pickpocket'
        : null;
    if (wingDefense !== null) {
      if (has('High-volume shooter')) {
        candidates.push({
          label: 'Two-way wing',
          score: evidence(wingDefense, 'High-volume shooter'),
        });
      } else if (has('Floor spacer')) {
        candidates.push({
          label: '3-and-D wing',
          score: evidence(wingDefense, 'Floor spacer'),
        });
      } else if (has('Downhill driver')) {
        candidates.push({
          label: 'Two-way slasher',
          score: evidence(wingDefense, 'Downhill driver'),
        });
      } else {
        candidates.push({ label: 'Wing stopper', score: evidence(wingDefense) });
      }
    }
    if (has('Midrange maestro') && (has('Isolation scorer') || has('High-usage engine'))) {
      candidates.push({
        label: 'Shot-creating wing',
        score: evidence(
          'Midrange maestro',
          has('Isolation scorer') ? 'Isolation scorer' : 'High-usage engine',
        ),
      });
    }
    if (has('Off-ball cutter') && (has('Floor spacer') || has('High-volume shooter'))) {
      candidates.push({
        label: 'Off-ball mover',
        score: evidence(
          'Off-ball cutter',
          has('High-volume shooter') ? 'High-volume shooter' : 'Floor spacer',
        ),
      });
    }
    const wingScoring = has('Isolation scorer')
      ? 'Isolation scorer'
      : has('Pick-and-roll maestro')
        ? 'Pick-and-roll maestro'
        : null;
    if (wingScoring !== null) {
      candidates.push({
        label: 'Scoring wing',
        score: evidence('High-usage engine', wingScoring),
      });
    }
    candidates.push({
      label: 'Floor spacer',
      score: Math.max(strengthOf('High-volume shooter'), strengthOf('Floor spacer')),
    });
    candidates.push({ label: 'Slashing wing', score: evidence('Downhill driver') });
    if (has('Transition weapon') && (has('Downhill driver') || has('Rim finisher'))) {
      candidates.push({
        label: 'Transition wing',
        score: evidence(
          'Transition weapon',
          has('Downhill driver') ? 'Downhill driver' : 'Rim finisher',
        ),
      });
    }
  }

  // Ties are common at the ceiling (many traits reach the 100th percentile), so
  // usage decides: a scorer with elite volume is described by his scoring first.
  const adjusted = candidates.map((entry) => ({
    ...entry,
    score: SPECIALIST_LABELS.has(entry.label)
      ? entry.score * SPECIALIST_LABEL_DISCOUNT
      : entry.score,
  }));
  const best = adjusted.reduce<{ label: string; score: number } | null>(
    (winner, entry) => (winner === null || entry.score > winner.score ? entry : winner),
    null,
  );
  const tied = adjusted.filter((entry) => best !== null && entry.score === best.score);
  const floor = isGuard ? 'Rotation guard' : isBig ? 'Rotation big' : 'Rotation wing';
  if (best === null || best.score <= 0) {
    if (isBig && has('High-usage engine')) return 'Scoring big';
    if (has('Owns the glass')) return 'Glass specialist';
    return floor;
  }
  if (tendencies.usageRate >= 30) {
    const scoring = adjusted
      .filter((entry) => SCORING_ARCHETYPES.has(entry.label))
      .sort((left, right) => right.score - left.score)[0];
    if (scoring !== undefined && scoring.score >= best.score - 0.06) return scoring.label;
  }
  if (tied.length > 1) {
    const gravity = tied.find((entry) => entry.label === 'Gravity shooter');
    if (gravity !== undefined) return gravity.label;
  }
  return best.label;
}
