include!("possession-layout.gen.rs");

static mut INPUT: [f64; CAPACITY] = [0.0; CAPACITY];
static mut OUTPUT: [f64; OUTPUT_CAPACITY] = [0.0; OUTPUT_CAPACITY];
static mut HOOK_OUT: [f64; HOOK_CAPACITY] = [0.0; HOOK_CAPACITY];

#[derive(Clone)]
struct ApronFact {
    kind: u32,
    ordinal: u32,
    passer: String,
    defender: String,
}

struct ApronState {
    active: bool,
    side: u32,
    payroll: u32,
    ordinals: [u32; 2],
    offense: u32,
    ordinal: u32,
    offense_ordinal: u32,
    defense_ordinal: u32,
    strike: bool,
    facts: Vec<ApronFact>,
}

impl ApronState {
    fn new(side: u32, payroll: u32) -> Self {
        Self {
            active: false,
            side,
            payroll,
            ordinals: [0, 0],
            offense: 0,
            ordinal: 0,
            offense_ordinal: 0,
            defense_ordinal: 0,
            strike: false,
            facts: Vec::new(),
        }
    }
    fn push_fact(&mut self, kind: u32, ordinal: u32) {
        self.facts.push(ApronFact {
            kind,
            ordinal,
            passer: String::new(),
            defender: String::new(),
        });
    }
}

static mut APRON_STATES: Vec<Option<ApronState>> = Vec::new();

fn apron_ref(handle: u32) -> Option<&'static ApronState> {
    if handle == 0 {
        return None;
    }
    unsafe {
        let states = &*core::ptr::addr_of!(APRON_STATES);
        states
            .get(handle as usize - 1)
            .and_then(|state| state.as_ref())
    }
}

fn apron_mut(handle: u32) -> Option<&'static mut ApronState> {
    if handle == 0 {
        return None;
    }
    unsafe {
        let states = &mut *core::ptr::addr_of_mut!(APRON_STATES);
        states
            .get_mut(handle as usize - 1)
            .and_then(|state| state.as_mut())
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_create(side: u32, payroll: u32) -> u32 {
    if side > 1 || (payroll != 1 && payroll != 2) {
        return 0;
    }
    let state = ApronState::new(side, payroll);
    unsafe {
        let states = &mut *core::ptr::addr_of_mut!(APRON_STATES);
        for (index, slot) in states.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(state);
                return index as u32 + 1;
            }
        }
        states.push(Some(state));
        states.len() as u32
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_destroy(handle: u32) {
    unsafe {
        let states = &mut *core::ptr::addr_of_mut!(APRON_STATES);
        if let Some(slot) = states.get_mut(handle as usize - 1) {
            *slot = None;
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_reset(handle: u32, side: u32, payroll: u32) -> u32 {
    if side > 1 || (payroll != 1 && payroll != 2) {
        return 1;
    }
    let Some(state) = apron_mut(handle) else {
        return 1;
    };
    *state = ApronState::new(side, payroll);
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_begin(handle: u32, offense: u32) -> u32 {
    if offense > 1 {
        return 1;
    }
    let Some(state) = apron_mut(handle) else {
        return 1;
    };
    let index = offense as usize;
    state.ordinals[index] += 1;
    let ordinal = state.ordinals[index];
    let defense_ordinal = state.ordinals[1 - index];
    let strike = offense != state.side && state.payroll == 2 && ordinal % 10 == 0;
    state.active = true;
    state.offense = offense;
    state.ordinal = ordinal;
    state.offense_ordinal = ordinal;
    state.defense_ordinal = defense_ordinal;
    state.strike = strike;
    if strike {
        state.push_fact(1, ordinal);
    }
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_end(handle: u32) {
    if let Some(state) = apron_mut(handle) {
        state.active = false;
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_offense_ordinal(handle: u32) -> u32 {
    apron_ref(handle).map_or(0, |state| state.offense_ordinal)
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_defense_ordinal(handle: u32) -> u32 {
    apron_ref(handle).map_or(0, |state| state.defense_ordinal)
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_isolation(_handle: u32) -> u32 {
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_strike(handle: u32) -> u32 {
    apron_ref(handle).map_or(0, |state| (state.active && state.strike) as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_interception_chance(handle: u32, offense: u32) -> f64 {
    let Some(state) = apron_ref(handle) else {
        return 0.0;
    };
    if offense != state.side {
        return 0.0;
    }
    if state.payroll == 1 { 0.012 } else { 0.05 }
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_record_interception(handle: u32) -> u32 {
    let Some(state) = apron_mut(handle) else {
        return 1;
    };
    if !state.active {
        return 1;
    }
    let ordinal = state.ordinal;
    state.push_fact(2, ordinal);
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_fact_count(handle: u32) -> u32 {
    apron_ref(handle).map_or(0, |state| state.facts.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_fact_kind(handle: u32, index: u32) -> u32 {
    apron_ref(handle)
        .and_then(|state| state.facts.get(index as usize))
        .map_or(0, |fact| fact.kind)
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_fact_ordinal(handle: u32, index: u32) -> u32 {
    apron_ref(handle)
        .and_then(|state| state.facts.get(index as usize))
        .map_or(0, |fact| fact.ordinal)
}

#[unsafe(no_mangle)]
pub extern "C" fn input_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(INPUT).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(OUTPUT).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn hook_output_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(HOOK_OUT).cast()
}

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn derived_create(seed: *const u8, length: u32) -> u32;
    fn derived_next_host(handle: u32) -> f64;
    fn derived_pick_host(handle: u32, weights: *const f64, length: u32, total: f64) -> u32;
    fn derived_int_host(handle: u32, min: i32, max: i32) -> i32;

    fn rng_next() -> f64;
    fn rng_chance(probability: f64) -> u32;
    fn rng_pick(table: *const f64, length: u32) -> u32;

    fn hook_sync(remaining: f64, clock: f64, has_clock: u32);
    fn hook_full_clock(side: u32) -> f64;
    fn hook_rebound_clock(side: u32) -> f64;
    fn hook_shot_clock_violation(side: u32, limit_seconds: f64);
    fn hook_cancel_turnover(offense: u32, handler: u32) -> u32;
    fn hook_turnover(offense: u32, handler: u32, cancelled: u32);
    fn hook_steal(defense: u32, stealer: u32);
    fn hook_shot_plan(
        out: *mut f64,
        offense: u32,
        defense: u32,
        shooter: u32,
        zone: u32,
        action: u32,
        passed: u32,
    ) -> u32;
    fn hook_foul(
        out: *mut f64,
        fouler_side: u32,
        fouler: u32,
        offense_side: u32,
        shooter: i32,
        shooting: u32,
        made: u32,
        in_bonus: u32,
        zone: i32,
    ) -> u32;
    fn hook_field_goal(
        offense: u32,
        shooter: u32,
        made: u32,
        three: u32,
        passed: u32,
        shot_kind: u32,
        putback: u32,
        zone: u32,
    );
    fn hook_free_throw(side: u32, shooter: u32, made: u32, bonus: u32);
    fn hook_assist(offense: u32, assister: u32, scorer: u32);
    fn hook_rebound(side: u32, rebounder: u32, offensive: u32);
    fn hook_block(defense: u32, blocker: u32, shooter: u32);
    fn hook_pass_intercepted(passer: u32, defender: u32);
    fn hook_effects_trip(
        handler_valid: u32,
        handler: u32,
        shooter_valid: u32,
        shooter: u32,
        defender_valid: u32,
        defender: u32,
        rebound0: f64,
        rebound1: f64,
    );
}

struct Reader<'a> {
    data: &'a [f64],
    cursor: usize,
}
impl<'a> Reader<'a> {
    fn f(&mut self) -> f64 {
        let value = self.data[self.cursor];
        self.cursor += 1;
        value
    }
    fn slice(&mut self, count: usize) -> &'a [f64] {
        let result = &self.data[self.cursor..self.cursor + count];
        self.cursor += count;
        result
    }
    fn usize(&mut self) -> usize {
        self.f() as usize
    }
}

#[allow(dead_code)]
#[derive(Clone, Copy)]
struct Constants {
    mean_trip: f64,
    era_poss: f64,
    pass_anchor: f64,
    min_start: f64,
    min_trip: f64,
    shot_clock: f64,
    inbound: f64,
    continuation: f64,
    non_shooting_foul: f64,
    offensive_foul_share: f64,
    foul_trouble_start: f64,
    foul_avoid_per: f64,
    foul_avoid_floor: f64,
    bonus_regulation: f64,
    bonus_overtime: f64,
    fouled_shot_scale: f64,
    has_havoc: bool,
    has_effects: bool,
    has_apron: bool,
    off_rebound_rate: f64,
    off_rebound_scale: f64,
    off_rebound_range: f64,
    off_rebound_rim_bonus: f64,
    off_rebound_perimeter_penalty: f64,
    disqualification_limit: f64,
    internal_rng: bool,
}

struct Adjusted<'a> {
    struck: bool,
    count: usize,
    map: &'a [f64],
    defensive_rebound_mean: f64,
    stealer: &'a [f64],
    defensive_rebound: &'a [f64],
    defenders: &'a [f64],
    uniform: &'a [f64],
}
impl<'a> Adjusted<'a> {
    fn none() -> Self {
        Self {
            struck: false,
            count: 0,
            map: &[],
            defensive_rebound_mean: 0.0,
            stealer: &[],
            defensive_rebound: &[],
            defenders: &[],
            uniform: &[],
        }
    }
}

#[allow(dead_code)]
struct Team<'a> {
    count: usize,
    initiator: &'a [f64],
    fouler: &'a [f64],
    stealer: &'a [f64],
    offensive_rebound: &'a [f64],
    defensive_rebound: &'a [f64],
    free_throw: &'a [f64],
    free_throw_shooter: &'a [f64],
    offensive_rebound_mean: f64,
    defensive_rebound_mean: f64,
    spacing: f64,
    pressure: f64,
    steal_probability: f64,
    turnover: [&'a [f64]; 2],
    actions: &'a [f64],
    passes: &'a [f64],
    teammates: &'a [f64],
    zones: &'a [f64],
    defenders: &'a [f64],
    contests: &'a [f64],
    shot: [[&'a [f64]; 7]; 2],
    anchor: &'a [f64],
    block_value: [&'a [f64]; 2],
    block_max: [&'a [f64]; 2],
    shooting_foul: &'a [f64],
    assist: [&'a [f64]; 2],
    make_adjustment: &'a [f64],
    assist_adjustment: f64,
    creation_passed: &'a [f64],
    creation_self: &'a [f64],
    action_risk: &'a [f64],
    rim_deterrence: &'a [f64],
    baseline_block: &'a [f64],
    rebound_delta: &'a [f64],
    self_volume_penalty: &'a [f64],
    assisted_volume_penalty: &'a [f64],
    pace_factor: f64,
    start_factors: &'a [f64],
    adaptation_strength: f64,
    defender_rim: &'a [f64],
    foul_scale: &'a [f64],
    defender_availability: &'a [f64],
    defender_rebound_availability: &'a [f64],
    interaction_active: bool,
    adjusted: Adjusted<'a>,
}
impl<'a> Team<'a> {
    fn read(r: &mut Reader<'a>, count: usize, shooters: usize) -> Self {
        let initiator = r.slice(count + 1);
        let fouler = r.slice(count + 1);
        let stealer = r.slice(count + 1);
        let offensive_rebound = r.slice(count + 1);
        let defensive_rebound = r.slice(count + 1);
        let free_throw = r.slice(count);
        let free_throw_shooter = r.slice(count + 1);
        let offensive_rebound_mean = r.f();
        let defensive_rebound_mean = r.f();
        let spacing = r.f();
        let pressure = r.f();
        let steal_probability = r.f();
        let turnover = [r.slice(count), r.slice(count)];
        let actions = r.slice(count * 6 * 8);
        let passes = r.slice(count * 7);
        let teammates = r.slice(count * 7 * count);
        let zones = r.slice(count * 7 * 6);
        let defenders = r.slice(5 * count * (count + 1));
        let contests = r.slice(count * 5);
        let cell = count * 7 * 5;
        let mut shot = [[&[] as &[f64]; 7]; 2];
        for variant in 0..2 {
            for component in 0..7 {
                shot[variant][component] = r.slice(cell);
            }
        }
        let anchor = r.slice(count);
        let block_value = [r.slice(cell), r.slice(cell)];
        let block_max = [r.slice(cell), r.slice(cell)];
        let shooting_foul = r.slice(count * shooters * 5);
        let assist_cell = count * count * 7 * 5;
        let assist = [r.slice(assist_cell), r.slice(assist_cell)];
        let make_adjustment = r.slice(count * 2);
        let assist_adjustment = r.f();
        let creation_passed = r.slice(count * 7 * 5);
        let creation_self = r.slice(count * 7 * 5);
        let action_risk = r.slice(count * 7);
        let rim_deterrence = r.slice(count * 7);
        let baseline_block = r.slice(35);
        let rebound_delta = r.slice(5);
        let self_volume_penalty = r.slice(count);
        let assisted_volume_penalty = r.slice(count);
        let pace_factor = r.f();
        let start_factors = r.slice(6);
        let adaptation_strength = r.f();
        let defender_rim = r.slice(shooters);
        let foul_scale = r.slice(count * shooters * 7 * 5);
        let defender_availability = r.slice(count * shooters * 5);
        let defender_rebound_availability = r.slice(shooters);
        let interaction_active = r.f() != 0.0;
        let struck = r.f() != 0.0;
        let adjusted_count = r.usize();
        let adjusted = if struck {
            let map = r.slice(adjusted_count);
            let defensive_rebound_mean = r.f();
            let stealer = r.slice(adjusted_count + 1);
            let defensive_rebound = r.slice(adjusted_count + 1);
            let defenders = r.slice(5 * shooters * (adjusted_count + 1));
            let uniform = r.slice(adjusted_count + 1);
            Adjusted {
                struck,
                count: adjusted_count,
                map,
                defensive_rebound_mean,
                stealer,
                defensive_rebound,
                defenders,
                uniform,
            }
        } else {
            Adjusted::none()
        };
        Self {
            count,
            initiator,
            fouler,
            stealer,
            offensive_rebound,
            defensive_rebound,
            free_throw,
            free_throw_shooter,
            offensive_rebound_mean,
            defensive_rebound_mean,
            spacing,
            pressure,
            steal_probability,
            turnover,
            actions,
            passes,
            teammates,
            zones,
            defenders,
            contests,
            shot,
            anchor,
            block_value,
            block_max,
            shooting_foul,
            assist,
            make_adjustment,
            assist_adjustment,
            creation_passed,
            creation_self,
            action_risk,
            rim_deterrence,
            baseline_block,
            rebound_delta,
            self_volume_penalty,
            assisted_volume_penalty,
            pace_factor,
            start_factors,
            adaptation_strength,
            defender_rim,
            foul_scale,
            defender_availability,
            defender_rebound_availability,
            interaction_active,
            adjusted,
        }
    }
    fn shot_index(&self, shooter: usize, action: usize, zone: usize) -> usize {
        (shooter * 7 + action) * 5 + zone
    }
}

struct Rng {
    state: u32,
    internal: bool,
}
impl Rng {
    fn next(&mut self) -> f64 {
        if !self.internal {
            return unsafe { rng_next() };
        }
        self.state = self.state.wrapping_add(0x6d2b79f5);
        let mut t = (self.state ^ (self.state >> 15)).wrapping_mul(1 | self.state);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
    fn chance(&mut self, probability: f64) -> bool {
        if !self.internal {
            return unsafe { rng_chance(probability) != 0 };
        }
        if probability <= 0.0 {
            false
        } else if probability >= 1.0 {
            true
        } else {
            self.next() < probability
        }
    }
    fn pick(&mut self, table: &[f64]) -> usize {
        if !self.internal {
            return unsafe { rng_pick(table.as_ptr(), table.len() as u32) as usize };
        }
        let count = table.len() - 1;
        if table[0] <= 0.0 {
            return if count == 1 {
                0
            } else {
                (self.next() * count as f64).floor() as usize
            };
        }
        let mut roll = self.next() * table[0];
        for index in 0..count {
            let weight = table[index + 1];
            if roll < weight {
                return index;
            }
            roll -= weight;
        }
        count - 1
    }
}

const START_MADE: usize = 1;
const START_DEAD: usize = 2;
const START_TURNOVER: usize = 3;
const START_DEFENSIVE_REBOUND: usize = 4;
const START_OFFENSIVE_REBOUND: usize = 5;

#[derive(Clone, Copy)]
struct Plan {
    has: bool,
    defender: i32,
    contest_scale: f64,
    contest_delta: f64,
    make_delta: f64,
    block_delta: f64,
    shot_kind: usize,
    putback: bool,
    reach_contest: [f64; 10],
    reach_block: [f64; 10],
}

impl Plan {
    fn none() -> Self {
        Self {
            has: false,
            defender: -1,
            contest_scale: 1.0,
            contest_delta: 0.0,
            make_delta: 0.0,
            block_delta: 0.0,
            shot_kind: 0,
            putback: false,
            reach_contest: [0.0; 10],
            reach_block: [0.0; 10],
        }
    }
}

#[derive(Clone, Copy)]
struct FoulAwards {
    free_throws: usize,
    bonus_attempts: usize,
    technical: usize,
    technical_for_defense: bool,
    double_or_nothing: usize,
}

impl FoulAwards {
    fn none() -> Self {
        Self {
            free_throws: 0,
            bonus_attempts: 0,
            technical: 0,
            technical_for_defense: false,
            double_or_nothing: 0,
        }
    }
}

#[derive(Clone, Copy)]
struct FreeThrows {
    continues: bool,
    live_rebound_end: bool,
}

#[derive(Clone, Copy)]
#[allow(dead_code)]
struct Outcome {
    continues: bool,
    live_rebound_end: bool,
    shooter: i32,
    defender: i32,
}

struct Trip<'a> {
    c: &'a Constants,
    teams: &'a [Team<'a>; 2],
    dynamic: &'a [f64],
    battle: u32,
    rng: Rng,
    offense: usize,
    remaining: f64,
    started_remaining: f64,
    period_index: usize,
    score_margin: f64,
    period_fouls: [f64; 2],
    personal: [[f64; 10]; 2],
    possession_start: usize,
    clock: Option<f64>,
    dead: bool,
    foul_index: usize,
    continuations: usize,
    rush_penalty: f64,
    handler: i32,
    shooter: i32,
    defender: i32,
    trip_rebounds: [f64; 2],
    shooter_heat: [f64; 20],
    stats: [[[f64; STAT_FIELDS]; MAX_UNITS]; 2],
    evidence_base: usize,
    done: bool,
    ended: bool,
    period_ended: bool,
}

impl Trip<'_> {
    fn evidence_variant(&self, side: usize, player: usize) -> usize {
        let base = self.evidence_base + if side == 0 { 0 } else { self.teams[0].count };
        (self.dynamic[base + player] as usize).min(1)
    }
    fn sync(&self) {
        if self.battle != 0 {
            battle_sync(self.battle, self.remaining, self.clock);
            return;
        }
        unsafe {
            hook_sync(
                self.remaining,
                self.clock.unwrap_or(-1.0),
                self.clock.is_some() as u32,
            );
        }
    }
    fn host_full_clock(&self, side: usize) -> f64 {
        if self.battle != 0 {
            return battle_full_clock(self.battle, side);
        }
        unsafe { hook_full_clock(side as u32) }
    }
    fn host_rebound_clock(&self, side: usize) -> f64 {
        if self.battle != 0 {
            return battle_rebound_clock(self.battle, side);
        }
        unsafe { hook_rebound_clock(side as u32) }
    }
    fn host_shot_clock_violation(&mut self, side: usize, limit: f64) {
        if self.battle != 0 {
            battle_shot_clock_violation(self.battle, side, limit, self.remaining);
            return;
        }
        unsafe {
            hook_shot_clock_violation(side as u32, limit);
        }
    }
    fn host_cancel_turnover(&mut self, offense: usize, handler: usize) -> bool {
        if self.battle != 0 {
            return battle_cancel_turnover(self.battle, offense, handler);
        }
        unsafe { hook_cancel_turnover(offense as u32, handler as u32) != 0 }
    }
    fn host_turnover(&mut self, offense: usize, handler: usize, cancelled: bool) {
        if self.battle != 0 {
            battle_turnover(self.battle, offense, handler, cancelled);
            return;
        }
        unsafe {
            hook_turnover(offense as u32, handler as u32, cancelled as u32);
        }
    }
    fn host_steal(&mut self, defense: usize, stealer: usize) {
        if self.battle != 0 {
            battle_steal(self.battle, defense, stealer);
            return;
        }
        unsafe {
            hook_steal(defense as u32, stealer as u32);
        }
    }
    fn host_pass_intercepted(&mut self, offense: usize, passer: usize, defender: usize) {
        if self.battle != 0 {
            battle_pass_intercepted(self.battle, offense, passer, defender);
            return;
        }
        unsafe {
            hook_pass_intercepted(passer as u32, defender as u32);
        }
    }
    fn host_plan(
        &mut self,
        offense: usize,
        defense: usize,
        shooter: usize,
        zone: usize,
        action: usize,
        passed: bool,
    ) -> Plan {
        if self.battle != 0 {
            return battle_plan_shot(self.battle, offense, defense, shooter, zone, action, passed);
        }
        let out = core::ptr::addr_of_mut!(HOOK_OUT).cast::<f64>();
        let has = unsafe {
            hook_shot_plan(
                out,
                offense as u32,
                defense as u32,
                shooter as u32,
                zone as u32,
                action as u32,
                passed as u32,
            ) != 0
        };
        if !has {
            return Plan::none();
        }
        let values =
            unsafe { core::slice::from_raw_parts(out, POSSESSION_HOOK_SHOT_PLAN_DOUBLES) };
        let mut reach_contest = [0.0; 10];
        let mut reach_block = [0.0; 10];
        for index in 0..10 {
            reach_contest[index] =
                values[POSSESSION_HOOK_SHOT_PLAN_REACH_CONTEST_POINT_DELTA + index];
            reach_block[index] = values[POSSESSION_HOOK_SHOT_PLAN_REACH_BLOCK_POINT_DELTA + index];
        }
        Plan {
            has: true,
            defender: values[POSSESSION_HOOK_SHOT_PLAN_DEFENDER_SLOT] as i32,
            contest_scale: values[POSSESSION_HOOK_SHOT_PLAN_CONTEST_SCALE],
            contest_delta: values[POSSESSION_HOOK_SHOT_PLAN_CONTEST_POINT_DELTA],
            make_delta: values[POSSESSION_HOOK_SHOT_PLAN_MAKE_POINT_DELTA],
            block_delta: values[POSSESSION_HOOK_SHOT_PLAN_BLOCK_POINT_DELTA],
            shot_kind: values[POSSESSION_HOOK_SHOT_PLAN_SHOT_KIND] as usize,
            putback: values[POSSESSION_HOOK_SHOT_PLAN_PUTBACK] != 0.0,
            reach_contest,
            reach_block,
        }
    }
    fn host_foul(
        &mut self,
        fouler: usize,
        fouler_side: usize,
        offense_side: usize,
        shooter: i32,
        shooting: bool,
        made_shot: bool,
        in_bonus: bool,
        zone: i32,
    ) -> FoulAwards {
        if self.battle != 0 {
            return battle_foul(
                self.battle,
                fouler,
                fouler_side,
                offense_side,
                shooter,
                shooting,
                made_shot,
                in_bonus,
                zone,
            );
        }
        if !self.c.has_havoc {
            return FoulAwards::none();
        }
        let out = core::ptr::addr_of_mut!(HOOK_OUT).cast::<f64>();
        let has = unsafe {
            hook_foul(
                out,
                fouler_side as u32,
                fouler as u32,
                offense_side as u32,
                shooter,
                shooting as u32,
                made_shot as u32,
                in_bonus as u32,
                zone,
            ) != 0
        };
        if !has {
            return FoulAwards::none();
        }
        let values =
            unsafe { core::slice::from_raw_parts(out, POSSESSION_HOOK_FOUL_DOUBLES) };
        FoulAwards {
            free_throws: values[POSSESSION_HOOK_FOUL_FREE_THROWS_AWARDED] as usize,
            bonus_attempts: values[POSSESSION_HOOK_FOUL_BONUS_ATTEMPTS] as usize,
            technical: values[POSSESSION_HOOK_FOUL_TECHNICAL_FREE_THROWS] as usize,
            technical_for_defense: values[POSSESSION_HOOK_FOUL_TECHNICAL_FOR_DEFENSE] != 0.0,
            double_or_nothing: values[POSSESSION_HOOK_FOUL_DOUBLE_OR_NOTHING_FREE_THROWS]
                as usize,
        }
    }
    fn host_field_goal(
        &mut self,
        offense: usize,
        shooter: usize,
        made: bool,
        three: bool,
        passed: bool,
        shot_kind: usize,
        putback: bool,
        zone: usize,
    ) {
        if self.battle != 0 {
            battle_field_goal(
                self.battle,
                offense,
                shooter,
                made,
                three,
                passed,
                shot_kind,
                putback,
                zone,
            );
            return;
        }
        unsafe {
            hook_field_goal(
                offense as u32,
                shooter as u32,
                made as u32,
                three as u32,
                passed as u32,
                shot_kind as u32,
                putback as u32,
                zone as u32,
            );
        }
    }
    fn host_free_throw(&mut self, side: usize, shooter: usize, made: bool, bonus: bool) {
        if self.battle != 0 {
            battle_free_throw(self.battle, side, shooter, made, bonus);
            return;
        }
        unsafe {
            hook_free_throw(side as u32, shooter as u32, made as u32, bonus as u32);
        }
    }
    fn host_assist(&mut self, offense: usize, assister: usize, scorer: usize) {
        if self.battle != 0 {
            battle_assist(self.battle, offense, assister, scorer);
            return;
        }
        unsafe {
            hook_assist(offense as u32, assister as u32, scorer as u32);
        }
    }
    fn host_rebound(&mut self, side: usize, rebounder: usize, offensive: bool) {
        if self.battle != 0 {
            battle_rebound(self.battle, side, rebounder, offensive);
            return;
        }
        unsafe {
            hook_rebound(side as u32, rebounder as u32, offensive as u32);
        }
    }
    fn host_block(&mut self, defense: usize, blocker: usize, shooter: usize) {
        if self.battle != 0 {
            battle_block(self.battle, defense, blocker, shooter);
            return;
        }
        unsafe {
            hook_block(defense as u32, blocker as u32, shooter as u32);
        }
    }
    fn consume(&mut self, seconds: f64) -> f64 {
        let consumed = if seconds < self.remaining {
            seconds
        } else {
            self.remaining
        };
        self.remaining -= consumed;
        consumed
    }
    fn add(&mut self, side: usize, unit: usize, field: usize) {
        self.stats[side][0][field] += 1.0;
        self.stats[side][unit][field] += 1.0;
    }
    fn points(&mut self, side: usize, unit: usize, points: f64) {
        self.stats[side][0][0] += points;
        self.stats[side][unit][0] += points;
    }
    fn team_add(&mut self, side: usize, field: usize) {
        self.stats[side][0][field] += 1.0;
    }
    fn foul(&mut self, side: usize, player: usize) {
        self.add(side, player + 1, 13);
        self.period_fouls[side] += 1.0;
    }
    fn record_personal_foul(&mut self, side: usize, player: usize) {
        self.personal[side][player] += 1.0;
    }
    fn reached_disqualification(&self, side: usize, player: usize) -> bool {
        self.c.disqualification_limit > 0.0
            && self.personal[side][player] == self.c.disqualification_limit
    }
    fn pause_for_disqualification(&mut self) {
        self.possession_start = START_DEAD;
        self.finish_plain(false, self.remaining <= 0.0);
    }
    fn avoidance(&self, side: usize, player: usize) -> f64 {
        let trouble = (self.personal[side][player] - self.c.foul_trouble_start).max(0.0);
        (1.0 - self.c.foul_avoid_per * trouble * trouble).max(self.c.foul_avoid_floor)
    }
    // Foul-trouble ripple: a rim protector in foul trouble contests less
    // aggressively (real-game caution; anchored to the ~3-5 pts/100 swing a
    // targeted liability creates, bounded well below full removal). Starts
    // ramping at 3 fouls and reaches its cap at the disqualification limit;
    // fixed-five duel/havoc paths have interaction_active = 0 and stay on
    // their legacy seeded receipts.
    fn rim_foul_relief(&self, offense: usize, defense: usize) -> f64 {
        if !self.teams[offense].interaction_active || self.teams[offense].adaptation_strength <= 0.0 {
            return 0.0;
        }
        let rim = self.teams[offense].defender_rim;
        let count = self.teams[defense].count.min(rim.len());
        if count == 0 {
            return 0.0;
        }
        let limit = if self.c.disqualification_limit > 0.0 {
            self.c.disqualification_limit
        } else {
            6.0
        };
        if limit <= 3.0 {
            return 0.0;
        }
        let start = 3.0_f64;
        let denom = (limit - (start - 1.0)).max(1.0);
        let mut primary = 0usize;
        let mut max_weight = 0.0_f64;
        for slot in 0..count {
            let weight = rim[slot].max(0.0);
            if weight > max_weight {
                max_weight = weight;
                primary = slot;
            }
        }
        if max_weight <= 0.0 {
            return 0.0;
        }
        let fouls = self.personal[defense][primary];
        let trouble = ((fouls - (start - 1.0)).max(0.0) / denom).min(1.0);
        // Only genuine rim protectors pay: participation scales with their
        // normalized rim involvement.
        let relief = trouble * max_weight.min(1.0) * 0.30;
        relief.min(0.30)
    }
    fn fouler(&mut self, side: usize) -> usize {
        loop {
            let table = self.teams[side].fouler;
            let player = self.rng.pick(table);
            if self.rng.chance(self.avoidance(side, player)) {
                return player;
            }
        }
    }
    fn rebound_probability(&self, offense: usize, defense: usize, zone: usize, rim_commitment: f64) -> f64 {
        let team = &self.teams[offense];
        let defense_team = &self.teams[defense];
        let defensive_mean = if defense_team.adjusted.struck {
            defense_team.adjusted.defensive_rebound_mean
        } else {
            defense_team.defensive_rebound_mean
        };
        let ratio = (team.offensive_rebound_mean - defensive_mean) / self.c.off_rebound_range;
        let zone_adjust = if zone < 2 {
            self.c.off_rebound_rim_bonus
        } else {
            -self.c.off_rebound_perimeter_penalty
        };
        // Rim commitment cost: the defense's own rim protector (or help
        // rotating from the interior) challenges the shot instead of boxing
        // out, so close misses leak more offensive rebounds. The offense's
        // interaction block carries the defense's deterrence for this shooter,
        // action, and contest, plus per-defender rim involvement.
        let commitment_cost = if zone < 2 {
            (rim_commitment * 0.15).min(0.03)
        } else {
            0.0
        };
        let base = self.c.off_rebound_rate
            + ratio * self.c.off_rebound_scale
            + zone_adjust
            + team.rebound_delta[zone.min(4)]
            + commitment_cost;
        0.45_f64.min(0.12_f64.max(base))
    }
    fn rim_commitment(
        &self,
        offense: usize,
        shooter: usize,
        action: usize,
        zone: usize,
        defender: usize,
    ) -> f64 {
        if zone >= 2 {
            return 0.0;
        }
        let table = &self.teams[offense];
        let deterrence = table.rim_deterrence[shooter * 7 + action];
        if deterrence <= 0.0 {
            return 0.0;
        }
        let direct = table.defender_rim.get(defender).copied().unwrap_or(0.0);
        let max_rim = table
            .defender_rim
            .iter()
            .copied()
            .fold(0.0_f64, f64::max);
        // If the on-ball defender is not a rim protector, a helper still has
        // to rotate and leaves the glass, at a smaller cost than a direct
        // rim-protector contest.
        let help = (max_rim - direct).max(0.0) * if zone == 0 { 0.45 } else { 0.2 };
        let zone_factor = if zone == 0 { 1.0 } else { 0.65 };
        let involvement = (direct + help).min(1.0);
        (deterrence * involvement * zone_factor).min(0.6)
    }
    fn defender_availability(
        &self,
        offense: usize,
        shooter: usize,
        defender: usize,
        zone: usize,
    ) -> f64 {
        let table = &self.teams[offense];
        if !table.interaction_active {
            return 1.0;
        }
        let defense_count = self.teams[1 - offense].count;
        if shooter >= table.count || defender >= defense_count {
            return 1.0;
        }
        let index = (shooter * defense_count + defender) * 5 + zone.min(4);
        table
            .defender_availability
            .get(index)
            .copied()
            .unwrap_or(1.0)
            .clamp(0.2, 1.0)
    }
    fn defender_rebound_availability(&self, offense: usize, defender: usize) -> f64 {
        let table = &self.teams[offense];
        if !table.interaction_active {
            return 1.0;
        }
        table
            .defender_rebound_availability
            .get(defender)
            .copied()
            .unwrap_or(1.0)
            .clamp(0.3, 1.0)
    }
    fn record_rebound_chances(&mut self, offense: usize, defense: usize) {
        for unit in 1..=self.teams[offense].count {
            self.stats[offense][unit][21] += 1.0;
        }
        for unit in 1..=self.teams[defense].count {
            self.stats[defense][unit][22] += 1.0;
        }
        self.team_add(offense, 17);
        self.trip_rebounds[offense] += 1.0;
        self.trip_rebounds[defense] += 1.0;
    }
    fn rebound_clock(&self, side: usize) -> f64 {
        if self.c.has_havoc {
            self.host_rebound_clock(side).min(14.0)
        } else {
            14.0
        }
    }
    fn offensive_rebound(&mut self, offense: usize) -> usize {
        let table = self.teams[offense].offensive_rebound;
        let player = self.rng.pick(table);
        self.add(offense, player + 1, 7);
        if self.c.has_havoc {
            self.host_rebound(offense, player, true);
        }
        self.possession_start = START_OFFENSIVE_REBOUND;
        if self.clock.is_some() {
            self.clock = Some(self.rebound_clock(offense));
        }
        player
    }
    fn pick_defensive_rebounder_once(&mut self, defense: usize, use_adjusted: bool) -> usize {
        if use_adjusted && self.teams[defense].adjusted.struck {
            let table = self.teams[defense].adjusted.defensive_rebound;
            let picked = self.rng.pick(table);
            self.adjusted_index(defense, picked)
        } else {
            let table = self.teams[defense].defensive_rebound;
            self.rng.pick(table)
        }
    }
    fn pick_defensive_rebounder(
        &mut self,
        offense: usize,
        defense: usize,
        use_adjusted: bool,
    ) -> usize {
        let mut picked = self.pick_defensive_rebounder_once(defense, use_adjusted);
        if !self.teams[offense].interaction_active {
            return picked;
        }
        for attempt in 0..10 {
            let available = self.defender_rebound_availability(offense, picked);
            if available >= 1.0 || self.rng.chance(available) {
                return picked;
            }
            if attempt == 9 {
                return picked;
            }
            picked = self.pick_defensive_rebounder_once(defense, use_adjusted);
        }
        picked
    }
    fn adjusted_index(&self, side: usize, index: usize) -> usize {
        let adjusted = &self.teams[side].adjusted;
        if adjusted.struck && index < adjusted.count {
            adjusted.map[index] as usize
        } else {
            index
        }
    }
    fn record_trip(&mut self) {
        if !self.c.has_effects {
            return;
        }
        unsafe {
            hook_effects_trip(
                (self.handler >= 0) as u32,
                self.handler.max(0) as u32,
                (self.shooter >= 0) as u32,
                self.shooter.max(0) as u32,
                (self.defender >= 0) as u32,
                self.defender.max(0) as u32,
                self.trip_rebounds[0],
                self.trip_rebounds[1],
            );
        }
    }
    fn finish_end(&mut self, ended: bool, period_ended: bool) {
        self.record_trip();
        self.done = true;
        self.ended = ended;
        self.period_ended = period_ended;
    }
    fn finish_plain(&mut self, ended: bool, period_ended: bool) {
        self.done = true;
        self.ended = ended;
        self.period_ended = period_ended;
    }
    fn sample_havoc(&mut self) {
        if self.remaining < self.c.min_start {
            self.finish_plain(false, true);
            return;
        }
        let offense = self.offense;
        let full = self.host_full_clock(offense);
        let raw = self.c.mean_trip * (0.6 + self.rng.next() * 0.8);
        let planned = if full == self.c.shot_clock {
            (raw * full / self.c.shot_clock).max(self.c.min_trip)
        } else {
            raw.max(self.c.min_trip)
        };
        let clock = self.clock.unwrap_or(0.0);
        if planned > clock && planned <= self.remaining {
            let overrun = if planned > 0.0 {
                ((planned - clock) / planned).max(0.0).min(1.0)
            } else {
                0.0
            };
            let violation_probability = (overrun * 0.35).min(0.25);
            let violation = self.rng.chance(violation_probability);
            let make_penalty = (0.02 + overrun * 0.3).min(0.1);
            if violation {
                let table = self.teams[offense].initiator;
                let handler = self.rng.pick(table);
                self.handler = handler as i32;
                let seconds = clock.max(0.0).min(self.remaining);
                self.consume(seconds);
                self.clock = Some(0.0);
                self.add(offense, handler + 1, 12);
                self.team_add(offense, 24);
                self.sync();
                self.host_shot_clock_violation(offense, full);
                self.team_add(offense, 15);
                self.possession_start = START_DEAD;
                let period_ended = self.remaining <= 0.0;
                self.finish_end(true, period_ended);
                return;
            }
            let seconds = clock.max(0.0).min(self.remaining);
            let rushed = self.consume(seconds);
            self.clock = Some(0.0);
            self.rush_penalty = make_penalty;
            self.dead = rushed >= self.started_remaining - self.c.min_start;
        } else {
            let consumed = self.consume(planned.min(self.remaining));
            let clock = self.clock.unwrap_or(0.0) - consumed;
            self.clock = Some(clock.max(0.0));
            if self.remaining <= 0.0 {
                self.finish_plain(false, true);
                return;
            }
            self.dead = consumed >= self.started_remaining - self.c.min_start;
        }
        self.phase_security();
    }
    fn sample_generic(&mut self) {
        if self.remaining < self.c.min_start {
            self.finish_plain(false, true);
            return;
        }
        // Score-state pace: leaders milk the clock (fewer possessions for the
        // trailer to erase a deficit), trailers hurry. Scaled by window so
        // blowouts shed late possessions instead of accumulating margin.
        let margin = self.score_margin;
        let late = self.period_index >= 3 && self.remaining <= 300.0;
        let closing = self.period_index >= 3 && self.remaining <= 180.0;
        let midgame = self.period_index >= 1 && self.remaining <= 600.0;
        let clock_factor = if late
            && (margin >= 10.0 || margin <= -10.0 || closing)
        {
            if margin >= 20.0 {
                1.6
            } else if margin >= 15.0 {
                1.4
            } else if margin >= 10.0 {
                1.25
            } else if margin >= 6.0 {
                1.18
            } else if margin >= 3.0 {
                1.08
            } else if margin <= -20.0 {
                1.3
            } else if margin <= -15.0 {
                1.0
            } else if margin <= -10.0 {
                0.8
            } else if margin <= -6.0 {
                0.84
            } else if margin <= -3.0 {
                0.9
            } else if margin <= -1.0 {
                0.95
            } else {
                1.0
            }
        } else if midgame {
            if self.teams[self.offense].interaction_active
                && self.teams[self.offense].adaptation_strength > 0.0
            {
                // Broadened score-state pace for interaction-active league
                // trips: leaders at 15+ milk the clock from Q2 on, big
                // trailers hurry. Legacy trips keep the narrower table
                // above/below so their seeded receipts are unchanged.
                if margin >= 25.0 {
                    1.5
                } else if margin >= 20.0 {
                    1.4
                } else if margin >= 15.0 {
                    1.25
                } else if margin >= 12.0 {
                    1.18
                } else if margin <= -20.0 {
                    0.8
                } else if margin <= -15.0 {
                    0.85
                } else if margin <= -12.0 {
                    0.9
                } else {
                    1.0
                }
            } else if margin >= 20.0 {
                1.4
            } else if margin >= 12.0 {
                1.18
            } else if margin <= -12.0 {
                0.9
            } else {
                1.0
            }
        } else if margin >= 25.0 {
            1.3
        } else {
            1.0
        };
        let pace_factor = self.teams[self.offense].pace_factor;
        let start_factor = self.teams[self.offense].start_factors
            [self.possession_start.min(5)];
        let raw = self.c.mean_trip
            * clock_factor
            * pace_factor
            * start_factor
            * (0.6 + self.rng.next() * 0.8);
        let clamped = raw.max(self.c.min_trip).min(self.c.shot_clock);
        let sampled = clamped.min(self.remaining);
        let consumed = self.consume(sampled);
        self.dead = consumed >= self.started_remaining - self.c.min_start;
        self.phase_security();
    }
    fn phase_security(&mut self) {
        self.sync();
        let offense = self.offense;
        let defense = 1 - offense;
        let forced = self.dynamic[POSSESSION_DYNAMIC_FORCED_ACTOR + offense] as i32;
        let handler = if forced >= 0 {
            forced as usize
        } else {
            let table = self.teams[offense].initiator;
            self.rng.pick(table)
        };
        self.handler = handler as i32;
        let evidence_variant = if self.c.has_havoc {
            self.evidence_variant(offense, handler)
        } else {
            0
        };
        let probability = self.teams[offense].turnover[evidence_variant][handler];
        if self.rng.chance(probability) {
            let cancelled = if self.c.has_havoc {
                self.host_cancel_turnover(offense, handler)
            } else {
                false
            };
            if self.c.has_havoc {
                self.host_turnover(offense, handler, cancelled);
            }
            if cancelled {
                self.phase_foul();
                return;
            }
            self.add(offense, handler + 1, 12);
            let steal_probability = self.teams[defense].steal_probability;
            let mut live_ball = false;
            if self.rng.chance(steal_probability) {
                live_ball = true;
                let adjusted = self.teams[defense].adjusted.struck;
                let picked = if adjusted {
                    let table = self.teams[defense].adjusted.stealer;
                    self.rng.pick(table)
                } else {
                    let table = self.teams[defense].stealer;
                    self.rng.pick(table)
                };
                let player = self.adjusted_index(defense, picked);
                self.add(defense, player + 1, 10);
                if self.c.has_havoc {
                    self.host_steal(defense, player);
                }
            }
            self.possession_start = if live_ball || !self.teams[offense].interaction_active { START_TURNOVER } else { START_DEAD };
            self.team_add(offense, 15);
            let period_ended = self.remaining <= 0.0;
            self.finish_end(true, period_ended);
            return;
        }
        self.phase_foul();
    }
    fn phase_foul(&mut self) {
        self.sync();
        let offense = self.offense;
        let defense = 1 - offense;
        if self.foul_index >= 4 {
            self.phase_shot();
            return;
        }
        self.foul_index += 1;
        // Intentional late foul ladder (deficit from the defense's view is
        // the offense's score margin): fouling too early hands a good FT
        // team points and expiry of the comeback window, so one-possession
        // deficits play straight up until the leader can nearly kill the
        // clock, while two-possession deficits foul earlier. Deficits of
        // 10+ are conceded.
        let deficit = self.score_margin;
        let foul_window = if deficit >= 1.0 && deficit <= 2.0 {
            self.remaining <= 26.0
        } else if deficit > 2.0 && deficit < 4.0 {
            self.remaining <= 14.0
        } else if deficit >= 4.0 && deficit < 5.0 {
            self.remaining <= 40.0
        } else if deficit >= 5.0 && deficit < 6.0 {
            self.remaining <= 44.0
        } else if deficit >= 6.0 && deficit < 7.0 {
            self.remaining <= 48.0
        } else if deficit >= 7.0 && deficit < 8.0 {
            self.remaining <= 38.0
        } else if deficit >= 8.0 && deficit < 9.0 {
            self.remaining <= 34.0
        } else if deficit >= 9.0 && deficit < 10.0 {
            self.remaining <= 30.0
        } else {
            false
        };
        let intentional = !self.c.has_havoc
            && self.period_index >= 3
            && self.remaining > 4.0
            && foul_window;
        if !intentional && !self.rng.chance(self.c.non_shooting_foul) {
            self.phase_shot();
            return;
        }
        if !intentional && self.rng.chance(self.c.offensive_foul_share) {
            let fouler = self.fouler(offense);
            let cancelled = if self.c.has_havoc {
                self.host_cancel_turnover(offense, fouler)
            } else {
                false
            };
            if self.c.has_havoc {
                self.host_turnover(offense, fouler, cancelled);
            }
            self.foul(offense, fouler);
            self.record_personal_foul(offense, fouler);
            let awards = self.call_foul(fouler, offense, offense, -1, false, false, false, -1);
            if !cancelled {
                self.add(offense, fouler + 1, 12);
            }
            if awards.technical > 0 && awards.technical_for_defense {
                self.granted_free_throw(defense, offense, true);
            }
            for _ in 0..awards.double_or_nothing {
                self.granted_free_throw(defense, offense, false);
            }
            if cancelled {
                self.phase_shot();
                return;
            }
            self.team_add(offense, 15);
            self.possession_start = START_DEAD;
            let period_ended = self.remaining <= 0.0;
            self.finish_end(true, period_ended);
            return;
        }
        let fouler = self.fouler(defense);
        self.foul(defense, fouler);
        self.record_personal_foul(defense, fouler);
        let disqualified = self.reached_disqualification(defense, fouler);
        let in_bonus = self.period_fouls[defense]
            >= if self.period_index >= 4 {
                self.c.bonus_overtime
            } else {
                self.c.bonus_regulation
            };
        let awards = self.call_foul(fouler, defense, offense, -1, false, false, in_bonus, -1);
        if in_bonus {
            let shooter = if self.handler >= 0 {
                self.handler as usize
            } else {
                let table = self.teams[offense].initiator;
                self.rng.pick(table)
            };
            self.possession_start = START_DEAD;
            let attempts = 2 + awards.technical + awards.double_or_nothing;
            let bonus_attempts = 2 + awards.technical;
            let free_throws = self.resolve_free_throws(
                offense,
                defense,
                shooter,
                attempts,
                self.dead,
                bonus_attempts,
                awards.double_or_nothing,
            );
            if free_throws.continues {
                if disqualified {
                    self.pause_for_disqualification();
                } else {
                    self.phase_continuation();
                }
                return;
            }
            self.team_add(offense, 15);
            let period_ended = self.remaining <= 0.0;
            self.finish_end(true, period_ended);
            return;
        }
        if awards.technical > 0 || awards.double_or_nothing > 0 {
            let table = self.teams[offense].free_throw_shooter;
            let shooter = self.rng.pick(table);
            let attempts = awards.technical + awards.double_or_nothing;
            self.resolve_free_throws(
                offense,
                defense,
                shooter,
                attempts,
                true,
                awards.technical,
                awards.double_or_nothing,
            );
            self.possession_start = START_DEAD;
        }
        if let Some(clock) = self.clock {
            let reset = if self.c.has_havoc {
                self.host_full_clock(offense).min(14.0)
            } else {
                14.0
            };
            self.clock = Some(clock.max(reset));
        }
        if disqualified {
            self.pause_for_disqualification();
        } else {
            self.phase_inbound();
        }
    }
    fn phase_inbound(&mut self) {
        self.consume(self.c.inbound);
        if self.clock.is_some() {
            let value = self.clock.unwrap_or(0.0) - self.c.inbound;
            self.clock = Some(if self.c.has_havoc {
                value.max(0.0)
            } else {
                value
            });
        }
        self.phase_foul();
    }
    fn phase_shot(&mut self) {
        self.sync();
        for heat in self.shooter_heat.iter_mut() {
            *heat *= 0.96;
        }
        // Team rhythm heat (slot 5) cools faster than individual shooter
        // heat: a defensive scheme keyed to the offense's recent makes
        // fades within a couple of trips once the makes stop.
        for side in 0..2 {
            self.shooter_heat[side * 10 + 5] *= 0.94;
        }
        let offense = self.offense;
        let defense = 1 - offense;
        let handler = if self.continuations == 0 {
            self.handler
        } else {
            -1
        };
        let before_fouls = if self.c.disqualification_limit > 0.0 {
            Some(self.personal[defense])
        } else {
            None
        };
        let outcome = self.resolve_shot(offense, defense, handler);
        self.shooter = outcome.shooter;
        self.defender = outcome.defender;
        if !outcome.continues {
            self.team_add(offense, 15);
            let period_ended = self.remaining <= 0.0;
            self.finish_end(true, period_ended);
            return;
        }
        if let Some(before_fouls) = before_fouls {
            if outcome.defender >= 0 {
                let defender = outcome.defender as usize;
                if self.reached_disqualification(defense, defender)
                    && self.personal[defense][defender] > before_fouls[defender]
                {
                    self.pause_for_disqualification();
                    return;
                }
            }
        }
        if self.continuations >= 4 {
            self.team_add(offense, 15);
            let period_ended = self.remaining <= 0.0;
            self.finish_end(true, period_ended);
            return;
        }
        self.phase_continuation();
    }
    fn phase_continuation(&mut self) {
        let offense = self.offense;
        self.continuations += 1;
        self.consume(self.c.continuation);
        self.sync();
        if self.clock.is_some() {
            let value = self.clock.unwrap_or(0.0) - self.c.continuation;
            self.clock = Some(value.max(0.0));
        }
        if self.c.has_havoc && self.clock.unwrap_or(f64::INFINITY) <= 0.0 {
            let handler = self.handler.max(0) as usize;
            self.add(offense, handler + 1, 12);
            self.team_add(offense, 24);
            let full = self.host_full_clock(offense);
            self.host_shot_clock_violation(offense, full);
            self.team_add(offense, 15);
            let period_ended = self.remaining <= 0.0;
            self.finish_end(true, period_ended);
            return;
        }
        if self.remaining < self.c.min_start {
            self.team_add(offense, 15);
            self.finish_end(true, true);
            return;
        }
        self.phase_shot();
    }
    fn resolve_shot(&mut self, offense: usize, defense: usize, handler: i32) -> Outcome {
        let forced = self.dynamic[POSSESSION_DYNAMIC_FORCED_ACTOR + offense] as i32;
        let initiator = if forced >= 0 {
            forced as usize
        } else if handler >= 0 {
            handler as usize
        } else {
            let table = self.teams[offense].initiator;
            self.rng.pick(table)
        };
        let action = if forced >= 0 {
            0
        } else {
            let table = self.teams[offense].actions;
            let start = self.possession_start;
            let offset = (initiator * 6 + start) * 8;
            self.rng.pick(&table[offset..offset + 8])
        };
        let mut shooter = initiator;
        let mut passed = false;
        if forced < 0 {
            let count = self.teams[offense].count;
            let passes = self.teams[offense].passes;
            let pass_probability = passes[initiator * 7 + action];
            if self.rng.chance(pass_probability) {
                let teammates = self.teams[offense].teammates;
                let offset = (initiator * 7 + action) * count;
                let index = self.rng.pick(&teammates[offset..offset + count]);
                shooter = if index >= initiator { index + 1 } else { index };
                passed = true;
            }
        }
        let interception = if passed {
            self.dynamic[POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE + offense]
        } else {
            0.0
        };
        if interception > 0.0 && self.rng.chance(interception) {
            let cancelled = if self.c.has_havoc {
                self.host_cancel_turnover(offense, initiator)
            } else {
                false
            };
            if self.c.has_havoc {
                self.host_turnover(offense, initiator, cancelled);
            }
            if !cancelled {
                let adjusted = self.teams[defense].adjusted.struck;
                let picked = if adjusted {
                    let table = self.teams[defense].adjusted.stealer;
                    self.rng.pick(table)
                } else {
                    let table = self.teams[defense].stealer;
                    self.rng.pick(table)
                };
                let stealer = self.adjusted_index(defense, picked);
                self.add(offense, initiator + 1, 12);
                self.add(defense, stealer + 1, 10);
                if self.c.has_havoc {
                    self.host_steal(defense, stealer);
                    self.host_pass_intercepted(offense, initiator, stealer);
                }
                self.possession_start = START_TURNOVER;
                return Outcome {
                    continues: false,
                    live_rebound_end: true,
                    shooter: -1,
                    defender: -1,
                };
            }
        }
        let action_risk = self.teams[offense].action_risk[initiator * 7 + action];
        if action_risk > 0.0 && self.rng.chance(action_risk) {
            let cancelled = if self.c.has_havoc {
                self.host_cancel_turnover(offense, initiator)
            } else {
                false
            };
            if self.c.has_havoc {
                self.host_turnover(offense, initiator, cancelled);
            }
            if !cancelled {
                self.add(offense, initiator + 1, 12);
                let steal_probability = self.teams[defense].steal_probability;
                let mut live_ball = false;
                if self.rng.chance(steal_probability) {
                    live_ball = true;
                    let adjusted_steal = self.teams[defense].adjusted.struck;
                    let picked_steal = if adjusted_steal {
                        let table = self.teams[defense].adjusted.stealer;
                        self.rng.pick(table)
                    } else {
                        let table = self.teams[defense].stealer;
                        self.rng.pick(table)
                    };
                    let stealer = self.adjusted_index(defense, picked_steal);
                    self.add(defense, stealer + 1, 10);
                    if self.c.has_havoc {
                        self.host_steal(defense, stealer);
                    }
                }
                self.possession_start = if live_ball || !self.teams[offense].interaction_active { START_TURNOVER } else { START_DEAD };
                return Outcome {
                    continues: false,
                    live_rebound_end: true,
                    shooter: -1,
                    defender: -1,
                };
            }
        }
        let zones = self.teams[offense].zones;
        let offset = (shooter * 7 + action) * 6;
        let mut zone = self.rng.pick(&zones[offset..offset + 6]);
        // Coverage adaptation (availability): a hot perimeter shooter gets
        // run off the line more often — fewer clean catch-and-shoot threes,
        // more drives and pull-ups instead. This runs before closing shot
        // selection so intentional late-game choices keep priority.
        // The tuner's adaptation strength also scales the team rhythm
        // response below; the per-shooter run-off keeps its own gentler
        // cap so star shot diet stays near the calibrated shape.
        let adaptation_strength = self.teams[offense].adaptation_strength.min(2.25);
        if zone >= 3 && adaptation_strength > 0.0 {
            let heat = self.shooter_heat[offense * 10 + shooter];
            let run_off = (heat * 0.04).min(0.28) * adaptation_strength;
            if run_off > 0.0 && self.rng.chance(run_off) {
                for _ in 0..2 {
                    let repick = self.rng.pick(&zones[offset..offset + 6]);
                    if repick < 3 {
                        zone = repick;
                        break;
                    }
                }
            }
        }
        // Rim deterrence: an elite rim-protection lineup talks the offense
        // out of some rim attempts (floaters, pull-ups, kick-outs instead).
        if zone < 2 {
            let relief = self.rim_foul_relief(offense, defense);
            let deterrence = self.teams[offense].rim_deterrence[shooter * 7 + action] * (1.0 - relief);
            if deterrence > 0.0 && self.rng.chance(deterrence) {
                let stricter = zone + 1;
                for _ in 0..3 {
                    let repick = self.rng.pick(&zones[offset..offset + 6]);
                    if repick >= stricter {
                        zone = repick;
                        break;
                    }
                }
            }
        }
        // Closing shot selection (generic path; battle trips always carry a
        // zero margin so they never enter these branches): down 3 late hunt
        // the tying three with urgency increasing as the clock runs down;
        // down 1-2 inside 20s avoid the rushed pull-up three in favor of a
        // higher-percentage look. Interaction-active league trips refine the
        // three-point priority by time; opt-out paths keep the legacy three
        // reroll loop so their seeded receipts stay reproducible.
        if self.period_index >= 3 && self.remaining <= 35.0 && self.score_margin <= -3.0 && self.score_margin > -4.0 {
            if self.teams[offense].interaction_active {
                if zone < 3 {
                    let prefer_three = if self.remaining <= 5.0 {
                        1.0
                    } else if self.remaining <= 12.0 {
                        0.92
                    } else if self.remaining <= 25.0 {
                        0.82
                    } else {
                        0.55
                    };
                    if self.rng.chance(prefer_three) {
                        for _ in 0..3 {
                            if zone >= 3 {
                                break;
                            }
                            zone = self.rng.pick(&zones[offset..offset + 6]);
                        }
                        if zone < 3 {
                            let w3 = zones[offset + 4];
                            let w4 = zones[offset + 5];
                            let total = w3 + w4;
                            if total > 0.0 {
                                zone = if self.rng.chance(w3 / total) { 3 } else { 4 };
                            }
                        }
                    }
                }
            } else {
                for _ in 0..3 {
                    if zone >= 3 {
                        break;
                    }
                    zone = self.rng.pick(&zones[offset..offset + 6]);
                }
            }
        } else if self.period_index >= 3 && self.remaining <= 20.0 && self.score_margin >= -2.0 && self.score_margin <= -1.0 && zone >= 3 {
            zone = self.rng.pick(&zones[offset..offset + 6]);
        }
        let mut plan = if self.c.has_havoc {
            self.host_plan(offense, defense, shooter, zone, action, passed)
        } else {
            Plan::none()
        };
        let has_plan_defender = plan.has && plan.defender >= 0;
        let defender_raw = if has_plan_defender {
            plan.defender as usize
        } else {
            self.pick_defender(defense, zone, shooter, !self.c.has_havoc)
        };
        let defender =
            if !has_plan_defender && !self.c.has_havoc && self.teams[defense].adjusted.struck {
                self.adjusted_index(defense, defender_raw)
            } else {
                defender_raw
            };
        if plan.has && !has_plan_defender {
            plan.contest_delta = plan.reach_contest[defender];
            plan.block_delta = plan.reach_block[defender];
        }
        if defender < self.teams[defense].count {
            self.add(defense, defender + 1, 23);
        }
        let shooter_variant = if self.c.has_havoc {
            self.evidence_variant(offense, shooter)
        } else {
            0
        };
        let defender_variant = if self.c.has_havoc && defender < self.teams[defense].count {
            self.evidence_variant(defense, defender)
        } else {
            0
        };
        let three = zone >= 3;
        let defense_count = self.teams[defense].count;
        let mut foul_probability =
            self.teams[offense].shooting_foul[(shooter * defense_count + defender) * 5 + zone];
        if self.teams[offense].interaction_active {
            let scale_index = ((shooter * defense_count + defender) * 7 + action) * 5 + zone;
            foul_probability = (foul_probability * self.teams[offense].foul_scale[scale_index]).min(0.35);
        }
        let rim_commitment = self.rim_commitment(offense, shooter, action, zone, defender);
        let mut drawn = self.rng.chance(foul_probability);
        if drawn {
            drawn = self.rng.chance(self.avoidance(defense, defender));
        }
        if drawn {
            self.foul(defense, defender);
            self.record_personal_foul(defense, defender);
            let make_delta = if plan.has {
                plan.make_delta - self.rush_penalty
            } else {
                0.0
            };
            let mut probability = self.make_probability(
                offense,
                defense,
                shooter,
                initiator,
                passed,
                action,
                zone,
                defender,
                shooter_variant,
                plan,
                make_delta,
            );
            probability *= self.c.fouled_shot_scale;
            let made = self.rng.chance(probability);
            let awards = self.call_foul(
                defender,
                defense,
                offense,
                shooter as i32,
                true,
                made,
                false,
                zone as i32,
            );
            // Official accounting: a missed shot on a shooting foul is not a
            // field-goal attempt (an and-one make is). The correction is part
            // of the interaction pass: paths with neutral interaction tables
            // (fixed-five duels, havoc, battle) keep legacy v31 recording so
            // their result/tape digests stay reproducible. A nonzero baseline
            // block table marks an interaction-active trip.
            let interaction_active = self.teams[offense].interaction_active;
            let record_fga = made || self.c.has_havoc || self.battle != 0 || !interaction_active;
            let heat_delta = self.three_heat_delta(offense, shooter, action, zone, shooter_variant, made);
            self.field_goal_attempt(offense, shooter, zone, made, three, passed, record_fga, heat_delta);
            self.havoc_record(plan, offense, shooter, made, three, passed, zone);
            let technical = awards.technical;
            let extra = awards.double_or_nothing;
            let bonus_attempts = awards.bonus_attempts + technical;
            let free_throws = if made {
                self.credit_assist(offense, shooter, initiator, action, zone, passed);
                self.resolve_free_throws(
                    offense,
                    defense,
                    shooter,
                    awards.free_throws.max(1) + technical + extra,
                    false,
                    bonus_attempts,
                    extra,
                )
            } else {
                if record_fga {
                    self.team_add(defense, 14);
                }
                let attempts = awards.free_throws.max(if three { 3 } else { 2 });
                self.resolve_free_throws(
                    offense,
                    defense,
                    shooter,
                    attempts + technical + extra,
                    self.dead,
                    bonus_attempts,
                    extra,
                )
            };
            if free_throws.continues {
                return Outcome {
                    continues: true,
                    live_rebound_end: false,
                    shooter: shooter as i32,
                    defender: defender as i32,
                };
            }
            if !free_throws.live_rebound_end {
                self.possession_start = START_DEAD;
            }
            return Outcome {
                continues: false,
                live_rebound_end: free_throws.live_rebound_end,
                shooter: shooter as i32,
                defender: defender as i32,
            };
        }
        let block_index = (defender * 7 + action) * 5 + zone;
        let block_value = self.teams[defense].block_value[defender_variant][block_index];
        let block_maximum = self.teams[defense].block_max[defender_variant][block_index];
        let block_delta = if plan.has { plan.block_delta } else { 0.0 };
        let block_availability = self.defender_availability(offense, shooter, defender, zone);
        let upper = block_maximum + if block_delta > 0.0 { block_delta } else { 0.0 };
        let mut block_probability = upper.min(
            ((block_value + block_delta).max(0.0) * block_availability).max(0.0),
        );
        if zone < 2 {
            block_probability *= 1.0 - self.rim_foul_relief(offense, defense);
        }
        if self.rng.chance(block_probability) {
            self.add(defense, defender + 1, 11);
            if self.c.has_havoc {
                self.host_block(defense, defender, shooter);
            }
            let heat_delta = self.three_heat_delta(offense, shooter, action, zone, shooter_variant, false);
            self.field_goal_attempt(offense, shooter, zone, false, three, passed, true, heat_delta);
            self.havoc_record(plan, offense, shooter, false, three, passed, zone);
            return self.rebound_after_miss(
                offense,
                defense,
                zone,
                self.dead,
                shooter as i32,
                defender as i32,
                rim_commitment,
            );
        }
        let make_delta = if plan.has {
            plan.make_delta - self.rush_penalty
        } else {
            0.0
        };
        let base_probability = self.make_probability(
            offense,
            defense,
            shooter,
            initiator,
            passed,
            action,
            zone,
            defender,
            shooter_variant,
            plan,
            make_delta,
        );
        let anchor = self.teams[offense].anchor[shooter];
        let shot_probability = if anchor >= 0.0 && !three {
            // The anchor was earned against a league-average block
            // environment. Divide by the BASELINE survival rate so the
            // actual blocker's survival rate moves the overall make
            // probability: overall = base * (1 - actual) / (1 - baseline).
            // A zero baseline table (battle paths) keeps the legacy
            // normalization exactly.
            let baseline = self.teams[offense].baseline_block[action * 5 + zone];
            if baseline > 0.0 {
                (base_probability / (1.0 - baseline).max(0.5)).min(0.97)
            } else {
                (base_probability / 0.5_f64.max(1.0 - block_probability)).min(0.97)
            }
        } else {
            base_probability
        };
        let made = self.rng.chance(shot_probability);
        let heat_delta = self.three_heat_delta(offense, shooter, action, zone, shooter_variant, made);
        self.field_goal_attempt(offense, shooter, zone, made, three, passed, true, heat_delta);
        self.havoc_record(plan, offense, shooter, made, three, passed, zone);
        if made {
            self.credit_assist(offense, shooter, initiator, action, zone, passed);
            self.possession_start = START_MADE;
            return Outcome {
                continues: false,
                live_rebound_end: false,
                shooter: shooter as i32,
                defender: defender as i32,
            };
        }
        self.rebound_after_miss(
            offense,
            defense,
            zone,
            self.dead,
            shooter as i32,
            defender as i32,
            rim_commitment,
        )
    }
    fn pick_defender_once(
        &mut self,
        defense: usize,
        zone: usize,
        shooter_slot: usize,
        use_adjusted: bool,
    ) -> usize {
        let count = self.teams[defense].count;
        let shooters = self.teams[self.offense].count;
        if use_adjusted && self.teams[defense].adjusted.struck {
            let adjusted = &self.teams[defense].adjusted;
            if shooter_slot < adjusted.count {
                let offset = (zone * shooters + shooter_slot) * (adjusted.count + 1);
                let slice = &adjusted.defenders[offset..offset + adjusted.count + 1];
                return self.rng.pick(slice);
            }
            let uniform = self.teams[defense].adjusted.uniform;
            return self.rng.pick(uniform);
        }
        let offset = (zone * shooters + shooter_slot) * (count + 1);
        let slice = &self.teams[defense].defenders[offset..offset + count + 1];
        self.rng.pick(slice)
    }
    fn pick_defender(
        &mut self,
        defense: usize,
        zone: usize,
        shooter_slot: usize,
        use_adjusted: bool,
    ) -> usize {
        let mut picked = self.pick_defender_once(defense, zone, shooter_slot, use_adjusted);
        if !self.teams[self.offense].interaction_active {
            return picked;
        }
        // Defensive availability biases help-defender selection without
        // building an unregistered temporary pick table: draw from the
        // prepared table and accept with the defender's positioning factor.
        for attempt in 0..12 {
            let actual = self.adjusted_index(defense, picked);
            let available =
                self.defender_availability(self.offense, shooter_slot, actual, zone);
            if available >= 1.0 || self.rng.chance(available) {
                return picked;
            }
            if attempt == 11 {
                return picked;
            }
            picked = self.pick_defender_once(defense, zone, shooter_slot, use_adjusted);
        }
        picked
    }
    fn make_probability(
        &mut self,
        offense: usize,
        defense: usize,
        shooter: usize,
        initiator: usize,
        passed: bool,
        action: usize,
        zone: usize,
        defender: usize,
        variant: usize,
        plan: Plan,
        make_delta: f64,
    ) -> f64 {
        let index = self.teams[offense].shot_index(shooter, action, zone);
        let base = self.teams[offense].shot[variant][0][index];
        let skill = self.teams[offense].shot[variant][1][index];
        let era = self.teams[offense].shot[variant][2][index];
        let spacing = self.teams[offense].shot[variant][3][index];
        let quality = self.teams[offense].shot[variant][4][index];
        let calibration = self.teams[offense].shot[variant][5][index];
        let floor = self.teams[offense].shot[variant][6][index];
        let mut penalty = self.teams[defense].contests[defender * 5 + zone];
        if self.teams[offense].interaction_active {
            penalty *= self.defender_availability(offense, shooter, defender, zone);
            if zone < 2 && penalty > 0.0 {
                // Foul-trouble ripple: the rim protector plays softer, so
                // paint contests are less effective while he is in trouble.
                // Negative (poor-defender) contest penalties keep their full
                // value so this never makes a weak defender's mistake worse.
                penalty *= 1.0 - self.rim_foul_relief(offense, defense);
            }
        }
        let contest_scale = if plan.has { plan.contest_scale } else { 1.0 };
        let contest_delta = if plan.has { plan.contest_delta } else { 0.0 };
        let contest = -penalty * contest_scale + contest_delta + make_delta;
        let late = if self.remaining <= 4.0 {
            -(0.04 + ((4.0 - self.remaining) / 4.0).max(0.0).min(1.0) * 0.06)
        } else {
            0.0
        };
        let effects = self.teams[offense].make_adjustment[shooter * 2 + defense];
        let creation_cell = (initiator * 7 + action) * 5 + zone;
        let creation = if passed {
            self.teams[offense].creation_passed[creation_cell]
        } else {
            self.teams[offense].creation_self[creation_cell]
        };
        let volume_penalty = if passed {
            self.teams[offense].assisted_volume_penalty[shooter]
        } else {
            self.teams[offense].self_volume_penalty[shooter]
        };
        // Defensive adaptation (coverage model): repeated opportunities
        // raise a shooter's heat in every zone; the defense schemes for
        // the hot individual (contest scaled by this defender's actual
        // contest level in the zone) and the spillover opens cleaner
        // looks for teammates catching the rotation.
        let strength = self.teams[offense].adaptation_strength;
        let shooter_strength = strength.min(3.25);
        let mut adaptation = 0.0;
        if strength > 0.0 {
            let heat = self.shooter_heat[offense * 10 + shooter];
            let defender_scale = (penalty / 0.07).min(1.4).max(0.6);
            adaptation -= (heat * 0.009).min(0.055) * shooter_strength * defender_scale;
            if passed {
                let mut max_heat = 0.0_f64;
                for mate in 0..self.teams[offense].count {
                    if mate != shooter {
                        let mate_heat = self.shooter_heat[offense * 10 + mate];
                        if mate_heat > max_heat {
                            max_heat = mate_heat;
                        }
                    }
                }
                adaptation += (max_heat * 0.009).min(0.055) * 0.3 * shooter_strength;
            }
        }
        // Team rhythm adaptation: an offense that has been making shots
        // faces a defense keyed up across every zone and player, not just
        // the hot shooter. This is the run-stopper — repeated makes make
        // the next good look scarcer until the defense cools.
        if strength > 0.0 && self.teams[offense].interaction_active {
            let rhythm = self.shooter_heat[offense * 10 + 5];
            // Era scaling is applied host-side to adaptation_strength
            // itself (see eraAdaptationScale in interactions.ts).
            adaptation -= (rhythm * 0.012).min(0.06) * strength;
        }
        let raw = base
            + skill
            + contest
            + era
            + spacing
            + quality
            + late
            + calibration
            + effects
            + creation
            - volume_penalty
            + adaptation;
        0.97_f64.min(floor.max(0.03_f64.max(raw)))
    }
    fn three_heat_delta(
        &self,
        offense: usize,
        shooter: usize,
        action: usize,
        zone: usize,
        variant: usize,
        made: bool,
    ) -> f64 {
        let index = self.teams[offense].shot_index(shooter, action, zone);
        let skill = self.teams[offense].shot[variant][1][index];
        let threat_norm = (skill / 0.08 * 0.5 + 0.5).min(1.0).max(0.0);
        // Perimeter makes heat a shooter most (closeouts fly at them);
        // interior/midrange repetition still raises coverage, less so.
        let (made_delta, miss_delta) = if zone >= 3 { (1.0, 0.35) } else { (0.55, 0.2) };
        (if made { made_delta } else { miss_delta }) * (0.7 + 0.6 * threat_norm)
    }
    fn field_goal_attempt(
        &mut self,
        side: usize,
        player: usize,
        zone: usize,
        made: bool,
        three: bool,
        passed: bool,
        record_stats: bool,
        heat_delta: f64,
    ) {
        if side * 10 + player < 20 {
            let slot = &mut self.shooter_heat[side * 10 + player];
            *slot = (*slot + heat_delta).min(8.0);
        }
        // Team rhythm: made baskets raise the whole offense's coverage
        // temperature (the defense loads up on what is working); misses
        // add nothing and the heat decays in phase_shot. Gated to
        // interaction-active trips so legacy/battle paths are untouched.
        if made
            && self.teams[side].interaction_active
            && self.teams[side].adaptation_strength > 0.0
        {
            let slot = &mut self.shooter_heat[side * 10 + 5];
            *slot = (*slot + if three { 1.5 } else { 1.0 }).min(7.0);
        }
        if !record_stats {
            return;
        }
        let unit = player + 1;
        self.add(side, unit, 2);
        self.add(side, unit, 25 + zone);
        if made {
            self.add(side, unit, 1);
            self.add(side, unit, 30 + zone);
            self.team_add(side, if passed { 18 } else { 19 });
            self.points(side, unit, if three { 3.0 } else { 2.0 });
        }
        if three {
            self.add(side, unit, 4);
            if made {
                self.add(side, unit, 3);
            }
        }
    }
    fn credit_assist(
        &mut self,
        offense: usize,
        shooter: usize,
        initiator: usize,
        action: usize,
        zone: usize,
        passed: bool,
    ) {
        if !passed {
            return;
        }
        self.stats[offense][initiator + 1][20] += 1.0;
        let variant = if self.c.has_havoc {
            self.evidence_variant(offense, initiator)
        } else {
            0
        };
        let count = self.teams[offense].count;
        let index = ((initiator * count + shooter) * 7 + action) * 5 + zone;
        let base = self.teams[offense].assist[variant][index];
        let adjustment = self.teams[offense].assist_adjustment;
        let probability = 0.99_f64.min(0.05_f64.max(base + adjustment));
        if !self.rng.chance(probability) {
            return;
        }
        self.add(offense, initiator + 1, 9);
        if self.c.has_havoc {
            self.host_assist(offense, initiator, shooter);
        }
    }
    fn resolve_free_throws(
        &mut self,
        offense: usize,
        defense: usize,
        shooter: usize,
        attempts: usize,
        dead_ball: bool,
        bonus_attempts: usize,
        trailing_attempts: usize,
    ) -> FreeThrows {
        let probability = self.teams[offense].free_throw[shooter];
        let bonus_from = attempts.saturating_sub(trailing_attempts + bonus_attempts);
        let bonus_until = attempts.saturating_sub(trailing_attempts);
        let mut outcome = FreeThrows {
            continues: false,
            live_rebound_end: false,
        };
        for index in 0..attempts {
            let last = index == attempts - 1;
            let made = self.rng.chance(probability);
            self.add(offense, shooter + 1, 6);
            if made {
                self.add(offense, shooter + 1, 5);
                self.points(offense, shooter + 1, 1.0);
            }
            if self.c.has_havoc {
                let bonus = bonus_attempts > 0 && index >= bonus_from && index < bonus_until;
                self.host_free_throw(offense, shooter, made, bonus);
            }
            if made {
                continue;
            }
            if last {
                if dead_ball {
                    self.team_add(defense, 14);
                } else {
                    outcome = self.rebound_from_live_missed_free_throw(offense, defense);
                }
                break;
            }
            self.team_add(defense, 14);
        }
        self.team_add(offense, 16);
        outcome
    }
    fn rebound_from_live_missed_free_throw(
        &mut self,
        offense: usize,
        defense: usize,
    ) -> FreeThrows {
        self.record_rebound_chances(offense, defense);
        let ratio = (self.teams[offense].offensive_rebound_mean
            - self.teams[defense].defensive_rebound_mean)
            / self.c.off_rebound_range;
        let base = self.c.off_rebound_rate
            + ratio * self.c.off_rebound_scale
            + self.c.off_rebound_rim_bonus
            + self.teams[offense].rebound_delta[0];
        let probability = 0.45_f64.min(0.12_f64.max(base));
        if self.rng.chance(probability) {
            self.offensive_rebound(offense);
            return FreeThrows {
                continues: true,
                live_rebound_end: false,
            };
        }
        let rebounder = self.pick_defensive_rebounder(offense, defense, false);
        self.add(defense, rebounder + 1, 8);
        if self.c.has_havoc {
            self.host_rebound(defense, rebounder, false);
        }
        self.possession_start = START_DEFENSIVE_REBOUND;
        FreeThrows {
            continues: false,
            live_rebound_end: true,
        }
    }
    fn rebound_after_miss(
        &mut self,
        offense: usize,
        defense: usize,
        zone: usize,
        dead: bool,
        shooter: i32,
        defender: i32,
        rim_commitment: f64,
    ) -> Outcome {
        if !dead {
            self.record_rebound_chances(offense, defense);
        }
        if dead {
            self.team_add(defense, 14);
            self.possession_start = START_DEAD;
            return Outcome {
                continues: false,
                live_rebound_end: false,
                shooter,
                defender,
            };
        }
        let probability = self.rebound_probability(offense, defense, zone, rim_commitment);
        if self.rng.chance(probability) {
            self.offensive_rebound(offense);
            return Outcome {
                continues: true,
                live_rebound_end: false,
                shooter,
                defender,
            };
        }
        let picked = self.pick_defensive_rebounder(offense, defense, true);
        self.add(defense, picked + 1, 8);
        if self.c.has_havoc {
            self.host_rebound(defense, picked, false);
        }
        self.possession_start = START_DEFENSIVE_REBOUND;
        Outcome {
            continues: false,
            live_rebound_end: true,
            shooter,
            defender,
        }
    }
    fn granted_free_throw(&mut self, offense: usize, defense: usize, bonus: bool) {
        let table = self.teams[offense].free_throw_shooter;
        let shooter = self.rng.pick(table);
        self.resolve_free_throws(
            offense,
            defense,
            shooter,
            1,
            true,
            if bonus { 1 } else { 0 },
            0,
        );
    }
    fn call_foul(
        &mut self,
        fouler: usize,
        fouler_side: usize,
        offense_side: usize,
        shooter: i32,
        shooting: bool,
        made_shot: bool,
        in_bonus: bool,
        zone: i32,
    ) -> FoulAwards {
        if !self.c.has_havoc {
            return FoulAwards::none();
        }
        self.host_foul(
            fouler,
            fouler_side,
            offense_side,
            shooter,
            shooting,
            made_shot,
            in_bonus,
            zone,
        )
    }
    fn havoc_record(
        &mut self,
        plan: Plan,
        offense: usize,
        shooter: usize,
        made: bool,
        three: bool,
        passed: bool,
        zone: usize,
    ) {
        if !self.c.has_havoc || !plan.has {
            return;
        }
        self.host_field_goal(
            offense,
            shooter,
            made,
            three,
            passed,
            plan.shot_kind,
            plan.putback,
            zone,
        );
    }
    fn write_output(&self) {
        let output = unsafe { core::slice::from_raw_parts_mut(output_ptr(), OUTPUT_CAPACITY) };
        output[POSSESSION_OUTPUT_ENDED] = self.ended as u32 as f64;
        output[POSSESSION_OUTPUT_PERIOD_ENDED] = self.period_ended as u32 as f64;
        output[POSSESSION_OUTPUT_SECONDS_REMAINING] = self.remaining;
        output[POSSESSION_OUTPUT_PERIOD_FOULS] = self.period_fouls[0];
        output[POSSESSION_OUTPUT_PERIOD_FOULS + 1] = self.period_fouls[1];
        output[POSSESSION_OUTPUT_POSSESSION_START_INDEX] = self.possession_start as f64;
        output[POSSESSION_OUTPUT_SHOT_CLOCK] = self.clock.unwrap_or(-1.0);
        output[POSSESSION_OUTPUT_HANDLER_VALID] = (self.handler >= 0) as u32 as f64;
        output[POSSESSION_OUTPUT_HANDLER] = self.handler.max(0) as f64;
        output[POSSESSION_OUTPUT_SHOOTER_VALID] = (self.shooter >= 0) as u32 as f64;
        output[POSSESSION_OUTPUT_SHOOTER] = self.shooter.max(0) as f64;
        output[POSSESSION_OUTPUT_DEFENDER_VALID] = (self.defender >= 0) as u32 as f64;
        output[POSSESSION_OUTPUT_DEFENDER] = self.defender.max(0) as f64;
        output[POSSESSION_OUTPUT_TRIP_REBOUNDS] = self.trip_rebounds[0];
        output[POSSESSION_OUTPUT_TRIP_REBOUNDS + 1] = self.trip_rebounds[1];
        output[POSSESSION_OUTPUT_RNG_STATE] = self.rng.state as f64;
        let mut cursor = POSSESSION_OUTPUT_PERSONAL_FOULS_OFFSET;
        for side in 0..2 {
            for player in 0..self.teams[side].count {
                output[cursor] = self.personal[side][player];
                cursor += 1;
            }
        }
        for side in 0..2 {
            for unit in 0..=self.teams[side].count {
                for field in 0..STAT_FIELDS {
                    output[cursor] = self.stats[side][unit][field];
                    cursor += 1;
                }
            }
        }
        // Adaptation state persisted for the TS host at a fixed trailing
        // offset beyond the maximum stats block (16 + 20 + 880 = 916).
        for side in 0..2 {
            for slot in 0..5 {
                output[916 + side * 5 + slot] = self.shooter_heat[side * 10 + slot];
            }
            output[926 + side] = self.shooter_heat[side * 10 + 5];
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn run_trip() -> u32 {
    let data = unsafe { core::slice::from_raw_parts(input_ptr(), CAPACITY) };
    let mut reader = Reader { data, cursor: 0 };
    if reader.f() != 1.0 {
        return 1;
    }
    let dynamic_offset = reader.usize();
    let mut c = Constants {
        mean_trip: reader.f(),
        era_poss: reader.f(),
        pass_anchor: reader.f(),
        min_start: reader.f(),
        min_trip: reader.f(),
        shot_clock: reader.f(),
        inbound: reader.f(),
        continuation: reader.f(),
        non_shooting_foul: reader.f(),
        offensive_foul_share: reader.f(),
        foul_trouble_start: reader.f(),
        foul_avoid_per: reader.f(),
        foul_avoid_floor: reader.f(),
        bonus_regulation: reader.f(),
        bonus_overtime: reader.f(),
        fouled_shot_scale: reader.f(),
        has_havoc: reader.f() != 0.0,
        has_effects: reader.f() != 0.0,
        has_apron: reader.f() != 0.0,
        off_rebound_rate: reader.f(),
        off_rebound_scale: reader.f(),
        off_rebound_range: reader.f(),
        off_rebound_rim_bonus: reader.f(),
        off_rebound_perimeter_penalty: reader.f(),
        disqualification_limit: reader.f(),
        internal_rng: false,
    };
    let count0 = reader.usize();
    let count1 = reader.usize();
    let _struck0 = reader.f();
    let _struck1 = reader.f();
    let internal_rng = reader.f() != 0.0;
    c.internal_rng = internal_rng;
    if count0 < 2
        || count0 > POSSESSION_MAX_PLAYERS_PER_SIDE
        || count1 < 2
        || count1 > POSSESSION_MAX_PLAYERS_PER_SIDE
    {
        return 2;
    }
    let team0 = Team::read(&mut reader, count0, count1);
    let team1 = Team::read(&mut reader, count1, count0);
    let teams = [team0, team1];
    if reader.cursor != dynamic_offset {
        return 4;
    }
    let dynamic = &data[dynamic_offset..];
    let offense = dynamic[POSSESSION_DYNAMIC_OFFENSE] as usize;
    if offense > 1 {
        return 3;
    }
    let clock_init = dynamic[POSSESSION_DYNAMIC_SHOT_CLOCK];
    let mut personal = [[0.0_f64; 10]; 2];
    let evidence_base = POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET + count0 + count1;
    let mut cursor = POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET;
    for side in 0..2 {
        for player in 0..teams[side].count {
            personal[side][player] = dynamic[cursor];
            cursor += 1;
        }
    }
    let mut trip = Trip {
        c: &c,
        teams: &teams,
        dynamic,
        battle: 0,
        rng: Rng {
            state: dynamic[POSSESSION_DYNAMIC_RNG_STATE] as u32,
            internal: c.internal_rng,
        },
        offense,
        remaining: dynamic[POSSESSION_DYNAMIC_SECONDS_REMAINING],
        started_remaining: dynamic[POSSESSION_DYNAMIC_SECONDS_REMAINING],
        period_index: dynamic[POSSESSION_DYNAMIC_PERIOD_INDEX] as usize,
        score_margin: dynamic[POSSESSION_DYNAMIC_SCORE_MARGIN],
        period_fouls: [
            dynamic[POSSESSION_DYNAMIC_PERIOD_FOULS],
            dynamic[POSSESSION_DYNAMIC_PERIOD_FOULS + 1],
        ],
        personal,
        possession_start: dynamic[POSSESSION_DYNAMIC_POSSESSION_START_INDEX] as usize,
        clock: if clock_init >= 0.0 {
            Some(clock_init)
        } else {
            None
        },
        dead: false,
        foul_index: 0,
        continuations: 0,
        rush_penalty: 0.0,
        handler: -1,
        shooter: -1,
        defender: -1,
        trip_rebounds: [0.0, 0.0],
        shooter_heat: [0.0; 20],
        stats: [[[0.0; STAT_FIELDS]; MAX_UNITS]; 2],
        evidence_base,
        done: false,
        ended: false,
        period_ended: false,
    };
    for side in 0..2 {
        for slot in 0..5 {
            trip.shooter_heat[side * 10 + slot] = dynamic[33 + side * 5 + slot];
        }
        // Slot 5 per side carries the team rhythm heat (see phase_shot);
        // the host persists it through dynamic slots 43..44, free in 5v5
        // layouts after the evidence block. Interaction-inactive trips
        // (battle, duels, fixed-five legacy paths) never read it.
        if trip.teams[side].interaction_active {
            trip.shooter_heat[side * 10 + 5] = dynamic[43 + side];
        }
    }
    if c.has_havoc {
        trip.sample_havoc();
    } else {
        trip.sample_generic();
    }
    trip.write_output();
    0
}


const BATTLE_SCRATCH_BYTES: usize = 1_048_576;
const HAVOC_PERSONAL_FOUL_LIMIT: i32 = 6;

static mut BATTLE_SCRATCH: [f64; BATTLE_SCRATCH_DOUBLES] = [0.0; BATTLE_SCRATCH_DOUBLES];
static mut BATTLE_STRING_SCRATCH: [u8; BATTLE_SCRATCH_BYTES] = [0; BATTLE_SCRATCH_BYTES];
static mut BATTLES: Vec<Option<Box<Battle>>> = Vec::new();

const MUT_GROWTH_SPURT: usize = 0;
const MUT_FOUR_POINT_DUNK: usize = 22;
const MUT_GOLDEN_ASSIST: usize = 23;
const MUT_HEAT_CHECK: usize = 24;
const MUT_SECOND_CHANCE_JACKPOT: usize = 25;
const MUT_AND_ONE_MACHINE: usize = 26;
const MUT_POSSESSION_REFUND: usize = 27;
const MUT_REBOUND_LOOP: usize = 28;
const MUT_THE_BOUNTY: usize = 29;
const MUT_FOUL_THIEF: usize = 30;
const MUT_BASKETBALL_ROULETTE: usize = 31;
const MUT_BUZZER_BANDIT: usize = 32;
const MUT_CHARITY_CASINO: usize = 33;
const MUT_COLD_BLOODED: usize = 34;
const MUT_TRIPLE_THREAT: usize = 35;
const MUT_CLONE_ARMY: usize = 36;
const MUT_TIME_LORD: usize = 37;
const MUT_BODY_SNATCHER: usize = 38;
const MUT_REVERSE_BASKETBALL: usize = 39;
const MUT_DOUBLE_OR_NOTHING: usize = 40;
const MUT_THE_GREAT_EQUALIZER: usize = 41;
const MUT_FUSION_DANCE: usize = 42;
const MUT_BASKETBALL_DARWINISM: usize = 43;
const MUT_OOPS_ALL_CENTERS: usize = 44;
const MUT_HOSTILE_TAKEOVER: usize = 45;

const CHANNEL_TWO_POINT: u16 = 1 << 0;
const CHANNEL_THREE_POINT: u16 = 1 << 1;
const CHANNEL_FREE_THROW: u16 = 1 << 3;
const ALL_CHANNELS: u16 = (1 << CHANNEL_COUNT) - 1;
const DARWINISM_CHANNELS: u16 = CHANNEL_TWO_POINT | CHANNEL_THREE_POINT | CHANNEL_FREE_THROW;

const HAVOC_DUNK_BASE: f64 = 0.15;
const HAVOC_DUNK_VERTICAL_WEIGHT: f64 = 0.45;
const HAVOC_DUNK_INSIDE_WEIGHT: f64 = 0.2;
const HAVOC_DUNK_HEIGHT_WEIGHT: f64 = 0.02;
const HAVOC_UNCOVERED_CONTEST_SCALE: f64 = 0.35;
const HAVOC_HELP_PRESSURE_CAP: f64 = 0.05;
const HAVOC_CONTEST_REACH_POINTS: f64 = 0.015;
const HAVOC_BLOCK_REACH_POINTS: f64 = 0.02;
const HAVOC_FINISH_HEIGHT_POINTS: f64 = 0.015;
const HAVOC_WINGSPAN_REBOUND_WEIGHT: f64 = 0.1;
const HAVOC_HEAT_EXPIRY_POSSESSIONS: i32 = 5;
const HAVOC_BOUNTY_EXPIRY_POSSESSIONS: i32 = 5;
const HAVOC_REBOUND_LOOP_EVERY: i32 = 3;
const HAVOC_GOLDEN_ASSIST_EVERY: i32 = 3;
const HAVOC_DOUBLE_OR_NOTHING_FOUL_FREE_THROWS: usize = 1;
const HAVOC_EXTRA_POSSESSION_RUSH_SECONDS: f64 = 12.0;
const HAVOC_DOUBLE_MISS_GIFT: f64 = 1.0;
const HAVOC_HEAT_STREAK_ARMS_AT: i32 = 2;
const HAVOC_ROULETTE_EVERY_ATTEMPTS: i32 = 4;
const HAVOC_BUZZER_WINDOW_TENTHS: i32 = 50;
const HAVOC_BUZZER_MISS_PENALTY: f64 = -1.0;
const HAVOC_DARWINISM_OWN_TEAM_REDUCTION: f64 = 3.0;
const HAVOC_DARWINISM_OPPONENT_REDUCTION: f64 = 5.0;
const HAVOC_COLD_BLOOD_MAX_BONUS: f64 = 5.0;
const HAVOC_COLD_BLOOD_OPPONENT_GIFT: f64 = 1.0;
const HAVOC_TRIPLE_THREAT_BONUS: f64 = 6.0;



struct Participant {
    team: usize,
    kind: u8,
    slot_index: usize,
    owner: i32,
    instance: String,
    player_id: String,
    version: String,
    source_overall: f64,
    mutations: u64,
    mutation_order: [usize; 3],
    mutation_count: usize,
    authority: u16,
    source_ratings: [f64; RATING_COUNT],
    source_tendencies: [f64; TENDENCY_COUNT],
    base_ratings: [f64; RATING_COUNT],
    base_tendencies: [f64; TENDENCY_COUNT],
    height: f64,
    original_height: f64,
    weight: f64,
    wingspan: f64,
    reach: f64,
    baseline_height: f64,
    ratings: [f64; RATING_COUNT],
    tendencies: [f64; TENDENCY_COUNT],
    evidence_mask: u16,
    active: bool,
    started: bool,
    replaced: bool,
    clone_exited: bool,
    committed_fouls: i32,
    charged_fouls: i32,
    swap_with: i32,
    swapped_by: i32,
    fg_streak: i32,
    heat_armed: bool,
    heat_armed_at: i32,
    fga_count: i32,
    assist_count: i32,
    shooting_fouls_drawn: i32,
    refund_used: [bool; 40],
    rebound_loop_count: i32,
    putback_armed_at: i32,
    bounty_armed: bool,
    bounty_armed_at: i32,
    active_seconds: f64,
    darwinism_decay: f64,
    fusion_donor: i32,
    fusion_owner: i32,
    cold_blood_streak: i32,
    triple_threat_period: i32,
    triple_threat_zones: u8,
    takeover_with: i32,
    takeover_by: i32,
    rollup: [[f64; ROLLUP_COUNTER_FIELDS]; MUTATION_COUNT],
    stats: [f64; STAT_FIELDS],
    personal_fouls: f64,
}

impl Participant {
    fn has(&self, mutation: usize) -> bool {
        self.mutations & (1u64 << mutation) != 0
    }
    fn rollup(&mut self, mutation: usize) -> Option<&mut [f64; ROLLUP_COUNTER_FIELDS]> {
        if self.has(mutation) {
            Some(&mut self.rollup[mutation])
        } else {
            None
        }
    }
}

struct BattleTeam {
    participants: Vec<usize>,
    active: Vec<usize>,
    extra_queue: Vec<i32>,
    centers_owner: i32,
    stats: [f64; STAT_FIELDS],
    period_points: Vec<f64>,
}

impl BattleTeam {
    fn new(_side: usize) -> Self {
        Self {
            participants: Vec::new(),
            active: Vec::new(),
            extra_queue: Vec::new(),
            centers_owner: -1,
            stats: [0.0; STAT_FIELDS],
            period_points: vec![0.0],
        }
    }
}

#[derive(Clone, Copy)]
struct DerivedStream {
    state: u32,
    external: bool,
}
struct CoverageCache {
    possession: u32,
    assignment: Vec<i32>,
    help: Vec<usize>,
    rng_state: DerivedStream,
    valid: bool,
}

impl CoverageCache {
    fn new(participants: usize) -> Self {
        Self {
            possession: u32::MAX,
            assignment: vec![-1; participants],
            help: Vec::new(),
            rng_state: DerivedStream {
                state: 0,
                external: false,
            },
            valid: false,
        }
    }
}

struct Battle {
    seed: String,
    game_number: u32,
    c: Constants,
    strings: Vec<String>,
    participants: Vec<Participant>,
    teams: [BattleTeam; 2],
    events: Vec<[f64; EVENT_FIELDS]>,
    scoring: Vec<[f64; SCORING_FIELDS]>,
    event_seq: u32,
    score_seq: u32,
    period: u32,
    possession_id: u32,
    seconds: f64,
    clock: Option<f64>,
    period_fouls: [f64; 2],
    personal_fouls: Vec<f64>,
    possession_start: usize,
    rng_state: u32,
    internal_rng: bool,
    shot_kind_ordinal: u32,
    coverage: CoverageCache,
    rushed_extra_side: i32,
    darwinism_dirty: bool,
    last_capped: [Vec<String>; 2],
    equalizer_applied: [bool; 2],
    last_time_lord: [f64; 2],
    layouts: Vec<Option<Vec<f64>>>,
    aprons: Vec<usize>,
    apron_targets: Vec<i32>,
    open: bool,
    destroyed: bool,
}

impl Battle {
    fn new() -> Self {
        Self {
            seed: String::new(),
            game_number: 1,
            c: Constants {
                mean_trip: 0.0,
                era_poss: 0.0,
                pass_anchor: 0.0,
                min_start: 0.0,
                min_trip: 0.0,
                shot_clock: 0.0,
                inbound: 0.0,
                continuation: 0.0,
                non_shooting_foul: 0.0,
                offensive_foul_share: 0.0,
                foul_trouble_start: 0.0,
                foul_avoid_per: 0.0,
                foul_avoid_floor: 0.0,
                bonus_regulation: 0.0,
                bonus_overtime: 0.0,
                fouled_shot_scale: 0.0,
                has_havoc: false,
                has_effects: false,
                has_apron: false,
                off_rebound_rate: 0.0,
                off_rebound_scale: 0.0,
                off_rebound_range: 0.0,
                off_rebound_rim_bonus: 0.0,
                off_rebound_perimeter_penalty: 0.0,
                disqualification_limit: 0.0,
                internal_rng: false,
            },
            strings: Vec::new(),
            participants: Vec::new(),
            teams: [BattleTeam::new(0), BattleTeam::new(1)],
            events: Vec::new(),
            scoring: Vec::new(),
            event_seq: 0,
            score_seq: 0,
            period: 1,
            possession_id: 0,
            seconds: 0.0,
            clock: None,
            period_fouls: [0.0; 2],
            personal_fouls: Vec::new(),
            possession_start: 0,
            rng_state: 0,
            internal_rng: true,
            shot_kind_ordinal: 0,
            coverage: CoverageCache::new(MAX_PARTICIPANTS),
            rushed_extra_side: -1,
            darwinism_dirty: false,
            last_capped: [Vec::new(), Vec::new()],
            equalizer_applied: [false, false],
            last_time_lord: [24.0, 24.0],
            layouts: (0..4).map(|_| None).collect(),
            aprons: Vec::new(),
            apron_targets: Vec::new(),
            open: false,
            destroyed: false,
        }
    }
    fn team(&self, side: usize) -> &BattleTeam {
        &self.teams[side]
    }
    fn participant(&self, index: i32) -> Option<&Participant> {
        if index < 0 {
            return None;
        }
        self.participants.get(index as usize)
    }
    fn participant_mut(&mut self, index: i32) -> Option<&mut Participant> {
        if index < 0 {
            return None;
        }
        self.participants.get_mut(index as usize)
    }
    fn active_owner_count(&self, side: usize, mutation: usize) -> usize {
        self.teams[side]
            .active
            .iter()
            .filter(|index| {
                self.participants
                    .get(**index)
                    .is_some_and(|participant| participant.has(mutation))
            })
            .count()
    }
    fn active_owners(&self, side: usize, mutation: usize) -> Vec<usize> {
        self.teams[side]
            .active
            .iter()
            .copied()
            .filter(|index| {
                self.participants
                    .get(*index)
                    .is_some_and(|participant| participant.has(mutation))
            })
            .collect()
    }
    fn evidence_mask_of(&self, index: usize) -> u16 {
        let Some(participant) = self.participants.get(index) else {
            return 0;
        };
        if participant.swap_with >= 0 || participant.swapped_by >= 0 {
            return ALL_CHANNELS;
        }
        if participant.fusion_donor >= 0 {
            return ALL_CHANNELS;
        }
        if participant.fusion_owner >= 0 {
            let owner_active = self
                .participant(participant.fusion_owner)
                .is_some_and(|owner| owner.active);
            if owner_active {
                return ALL_CHANNELS;
            }
        }
        if participant.darwinism_decay > 0.0 {
            return participant.authority | DARWINISM_CHANNELS;
        }
        participant.authority
    }
    fn clock_seconds(&self) -> f64 {
        self.seconds.max(0.0).round()
    }
    fn push_event(&mut self, kind: usize) -> usize {
        let sequence = self.event_seq;
        let mut record = [0.0; EVENT_FIELDS];
        record[BATTLE_EVENT_KIND] = kind as f64;
        record[BATTLE_EVENT_SEQUENCE] = sequence as f64;
        record[BATTLE_EVENT_GAME_NUMBER] = self.game_number as f64;
        record[BATTLE_EVENT_PERIOD] = self.period as f64;
        record[BATTLE_EVENT_CLOCK_SECONDS] = self.clock_seconds();
        record[BATTLE_EVENT_POSSESSION_ID] = self.possession_id as f64;
        self.events.push(record);
        self.event_seq = self.event_seq.wrapping_add(1);
        sequence as usize
    }
    fn set_event(&mut self, sequence: usize, field: usize, value: f64) {
        if let Some(record) = self.events.get_mut(sequence) {
            record[field] = value;
        }
    }
    fn push_scoring(&mut self, entry: [f64; SCORING_FIELDS]) -> usize {
        let sequence = self.score_seq;
        let mut record = entry;
        record[BATTLE_SCORING_SEQUENCE] = sequence as f64;
        record[BATTLE_SCORING_GAME_NUMBER] = self.game_number as f64;
        record[BATTLE_SCORING_PERIOD] = self.period as f64;
        record[BATTLE_SCORING_CLOCK_SECONDS] = self.clock_seconds();
        record[BATTLE_SCORING_POSSESSION_ID] = self.possession_id as f64;
        self.scoring.push(record);
        if record[BATTLE_SCORING_KIND] == SCORING_KIND_FIELD_GOAL as f64
            || record[BATTLE_SCORING_KIND] == SCORING_KIND_FREE_THROW as f64
        {
            if let Some(actor) = self.participant_mut(record[BATTLE_SCORING_ACTOR_INDEX] as i32) {
                if actor.swap_with >= 0 {
                    if let Some(counters) = actor.rollup(MUT_BODY_SNATCHER) {
                        counters[ROLLUP_SWAP_POINTS] += record[BATTLE_SCORING_POINTS];
                    }
                }
            }
        }
        self.score_seq = self.score_seq.wrapping_add(1);
        sequence as usize
    }
    fn attribute(&mut self, owner: i32, source: usize, points: f64) {
        let mutation = mutation_of_source(source);
        if let Some(participant) = self.participant_mut(owner) {
            if let Some(counters) = participant.rollup(mutation) {
                counters[ROLLUP_POINTS_DELTA] += points;
            }
        }
    }
    fn side_points(&self, side: usize) -> f64 {
        self.scoring
            .iter()
            .filter(|entry| entry[BATTLE_SCORING_SIDE] as usize == side)
            .map(|entry| entry[BATTLE_SCORING_POINTS])
            .fold(0.0, |total, points| total + points)
    }
    fn participant_points(&self, index: usize) -> f64 {
        self.scoring
            .iter()
            .filter(|entry| entry[BATTLE_SCORING_ACTOR_INDEX] as usize == index && entry[BATTLE_SCORING_KIND] as usize != SCORING_KIND_BONUS)
            .map(|entry| entry[BATTLE_SCORING_POINTS])
            .fold(0.0, |total, points| total + points)
    }
    fn team_bonus_points(&self, side: usize) -> f64 {
        self.scoring
            .iter()
            .filter(|entry| entry[BATTLE_SCORING_SIDE] as usize == side && entry[BATTLE_SCORING_KIND] as usize == SCORING_KIND_BONUS)
            .map(|entry| entry[BATTLE_SCORING_POINTS])
            .fold(0.0, |total, points| total + points)
    }
}

fn mutation_of_source(source: usize) -> usize {
    MUTATION_OF_SCORING_SOURCE
        .get(source)
        .copied()
        .unwrap_or(MUT_GROWTH_SPURT)
}

fn battle_ptr(handle: u32) -> Option<&'static mut Battle> {
    if handle == 0 {
        return None;
    }
    unsafe {
        let battles = &mut *core::ptr::addr_of_mut!(BATTLES);
        battles
            .get_mut(handle as usize - 1)
            .and_then(|entry| entry.as_deref_mut())
    }
}

fn battle_ref(handle: u32) -> Option<&'static Battle> {
    if handle == 0 {
        return None;
    }
    unsafe {
        let battles = &*core::ptr::addr_of!(BATTLES);
        battles
            .get(handle as usize - 1)
            .and_then(|entry| entry.as_deref())
    }
}

fn seed_state(seed: &str) -> u32 {
    let mut hash: u32 = 0x811c9dc5;
    for byte in seed.as_bytes() {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(0x01000193);
    }
    hash
}

fn season_digest_hex(material: &str) -> String {
    const OFFSETS: [u32; 4] = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
    let mut state = OFFSETS;
    for code in material.encode_utf16() {
        for value in state.iter_mut() {
            *value ^= code as u32;
            *value = value.wrapping_mul(0x01000193);
        }
    }
    let mut out = String::with_capacity(32);
    for value in state {
        out.push_str(&format!("{:08x}", value));
    }
    out
}

fn derived_rng_state(material: &str, external: bool) -> DerivedStream {
    let seed = season_digest_hex(material);
    DerivedStream {
        state: if external {
            unsafe { derived_create(seed.as_ptr(), seed.len() as u32) }
        } else {
            seed_state(&seed)
        },
        external,
    }
}
fn derived_next(stream: &mut DerivedStream) -> f64 {
    if stream.external {
        unsafe { derived_next_host(stream.state) }
    } else {
        internal_next(&mut stream.state)
    }
}
fn derived_pick(stream: &mut DerivedStream, total: f64, weights: &[f64]) -> usize {
    if stream.external {
        unsafe {
            derived_pick_host(stream.state, weights.as_ptr(), weights.len() as u32, total) as usize
        }
    } else {
        internal_weighted_pick(&mut stream.state, total, weights)
    }
}
fn derived_int(stream: &mut DerivedStream, min: i32, max: i32) -> i32 {
    if stream.external {
        unsafe { derived_int_host(stream.state, min, max) }
    } else {
        (derived_next(stream) * (max - min + 1) as f64).floor() as i32 + min
    }
}

fn internal_next(state: &mut u32) -> f64 {
    *state = state.wrapping_add(0x6d2b79f5);
    let mut t = (*state ^ (*state >> 15)).wrapping_mul(1 | *state);
    t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
    ((t ^ (t >> 14)) as f64) / 4294967296.0
}

fn internal_chance(state: &mut u32, probability: f64) -> bool {
    if probability <= 0.0 {
        false
    } else if probability >= 1.0 {
        true
    } else {
        internal_next(state) < probability
    }
}

fn internal_weighted_pick(state: &mut u32, total: f64, weights: &[f64]) -> usize {
    if weights.is_empty() {
        return 0;
    }
    if total <= 0.0 {
        return ((internal_next(state) * weights.len() as f64).floor() as usize)
            .min(weights.len() - 1);
    }
    let mut roll = internal_next(state) * total;
    for (index, weight) in weights.iter().enumerate() {
        if roll < *weight {
            return index;
        }
        roll -= *weight;
    }
    weights.len() - 1
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_scratch_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(BATTLE_SCRATCH).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_scratch_capacity() -> u32 {
    BATTLE_SCRATCH_DOUBLES as u32
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_string_scratch_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(BATTLE_STRING_SCRATCH).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_string_scratch_capacity() -> u32 {
    BATTLE_SCRATCH_BYTES as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_create() -> u32 {
    let battle = Box::new(Battle::new());
    unsafe {
        let battles = &mut *core::ptr::addr_of_mut!(BATTLES);
        for (index, slot) in battles.iter_mut().enumerate() {
            if slot.is_none() {
                *slot = Some(battle);
                return index as u32 + 1;
            }
        }
        battles.push(Some(battle));
        battles.len() as u32
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_destroy(handle: u32) {
    unsafe {
        let battles = &mut *core::ptr::addr_of_mut!(BATTLES);
        if let Some(slot) = battles.get_mut(handle as usize - 1) {
            if let Some(mut battle) = slot.take() {
                battle.destroyed = true;
            }
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_intern(handle: u32, length: u32) -> i32 {
    let Some(battle) = battle_ptr(handle) else {
        return -1;
    };
    let length = length as usize;
    if length > BATTLE_SCRATCH_BYTES {
        return -1;
    }
    let bytes = unsafe {
        core::slice::from_raw_parts(
            core::ptr::addr_of!(BATTLE_STRING_SCRATCH).cast::<u8>(),
            length,
        )
    };
    let text = match core::str::from_utf8(bytes) {
        Ok(value) => value.to_owned(),
        Err(_) => return -1,
    };
    battle.strings_push(text)
}

impl Battle {
    fn strings_push(&mut self, value: String) -> i32 {
        self.strings.push(value);
        self.strings.len() as i32 - 1
    }
}

struct BattleReader {
    data: &'static [f64],
    cursor: usize,
}

impl BattleReader {
    fn f(&mut self) -> f64 {
        let value = self.data[self.cursor];
        self.cursor += 1;
        value
    }
    fn u(&mut self) -> usize {
        self.f() as usize
    }
    fn i(&mut self) -> i32 {
        self.f() as i32
    }
    fn ratings(&mut self) -> [f64; RATING_COUNT] {
        let mut values = [0.0; RATING_COUNT];
        for value in values.iter_mut() {
            *value = self.f();
        }
        values
    }
    fn tendencies(&mut self) -> [f64; TENDENCY_COUNT] {
        let mut values = [0.0; TENDENCY_COUNT];
        for value in values.iter_mut() {
            *value = self.f();
        }
        values
    }
}

fn battle_scratch() -> &'static mut [f64] {
    unsafe {
        core::slice::from_raw_parts_mut(
            core::ptr::addr_of_mut!(BATTLE_SCRATCH).cast::<f64>(),
            BATTLE_SCRATCH_DOUBLES,
        )
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_init(handle: u32, length: u32) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 1;
    };
    let length = length as usize;
    if length > BATTLE_SCRATCH_DOUBLES {
        return 2;
    }
    let data = unsafe {
        core::slice::from_raw_parts(core::ptr::addr_of!(BATTLE_SCRATCH).cast::<f64>(), length)
    };
    let mut r = BattleReader { data, cursor: 0 };
    if r.f() != BATTLE_MAGIC || r.f() != BATTLE_VERSION {
        return 3;
    }
    battle.game_number = r.f() as u32;
    let seed_index = r.i();
    let flags = r.f() as u32;
    battle.internal_rng = flags & 1 == 0;
    battle.c = Constants {
        mean_trip: r.f(),
        era_poss: r.f(),
        pass_anchor: r.f(),
        min_start: r.f(),
        min_trip: r.f(),
        shot_clock: r.f(),
        inbound: r.f(),
        continuation: r.f(),
        non_shooting_foul: r.f(),
        offensive_foul_share: r.f(),
        foul_trouble_start: r.f(),
        foul_avoid_per: r.f(),
        foul_avoid_floor: r.f(),
        bonus_regulation: r.f(),
        bonus_overtime: r.f(),
        fouled_shot_scale: r.f(),
        off_rebound_rate: r.f(),
        off_rebound_scale: r.f(),
        off_rebound_range: r.f(),
        off_rebound_rim_bonus: r.f(),
        off_rebound_perimeter_penalty: r.f(),
        disqualification_limit: 0.0,
        has_havoc: true,
        has_effects: false,
        has_apron: flags & 16 != 0,
        internal_rng: flags & 1 == 0,
    };
    let participant_count = r.u();
    if participant_count > MAX_PARTICIPANTS {
        return 4;
    }
    let team0_count = r.u();
    let team1_count = r.u();
    if team0_count + team1_count != participant_count {
        return 5;
    }
    let apron_count = r.u();
    let mut apron_specs: Vec<(u32, u32, i32, u32)> = Vec::new();
    for _ in 0..apron_count {
        apron_specs.push((r.f() as u32, r.f() as u32, r.i(), r.f() as u32));
    }
    if seed_index < 0 {
        return 6;
    }
    battle.seed = battle
        .strings
        .get(seed_index as usize)
        .cloned()
        .unwrap_or_default();
    let strings = battle.strings.clone();
    battle.rng_state = seed_state(&battle.seed);
    battle.personal_fouls = vec![0.0; participant_count];
    battle.coverage = CoverageCache::new(participant_count);
    battle.participants.clear();
    battle.teams = [BattleTeam::new(0), BattleTeam::new(1)];
    for index in 0..participant_count {
        let team = r.u();
        let kind = r.f() as u8;
        let slot_index = r.u();
        let owner = r.i();
        let source_overall = r.f();
        let mutations = r.f() as u64;
        let mutation_order = [r.u(), r.u(), r.u()];
        let mutation_count = mutation_order.iter().filter(|value| **value > 0).count();
        let height = r.f();
        let weight = r.f();
        let wingspan = r.f();
        let reach = r.f();
        let baseline_height = r.f();
        let authority = r.f() as u16;
        let source_ratings = r.ratings();
        let source_tendencies = r.tendencies();
        let base_ratings = r.ratings();
        let base_tendencies = r.tendencies();
        let instance_index = r.i();
        let player_index = r.i();
        let version_index = r.i();
        let lookup = |idx: i32| -> String {
            if idx < 0 {
                String::new()
            } else {
                strings.get(idx as usize).cloned().unwrap_or_default()
            }
        };
        let instance = lookup(instance_index);
        let player_id = lookup(player_index);
        let version = lookup(version_index);
        battle.participants.push(Participant {
            team,
            kind,
            slot_index,
            owner,
            instance,
            player_id,
            version,
            source_overall,
            mutations,
            mutation_order,
            mutation_count,
            authority,
            source_ratings,
            source_tendencies,
            base_ratings,
            base_tendencies,
            height,
            original_height: height,
            weight,
            wingspan,
            reach,
            baseline_height,
            ratings: base_ratings,
            tendencies: base_tendencies,
            evidence_mask: authority,
            active: false,
            started: false,
            replaced: false,
            clone_exited: false,
            committed_fouls: 0,
            charged_fouls: 0,
            swap_with: -1,
            swapped_by: -1,
            fg_streak: 0,
            heat_armed: false,
            heat_armed_at: -1,
            fga_count: 0,
            assist_count: 0,
            shooting_fouls_drawn: 0,
            refund_used: [false; 40],
            rebound_loop_count: 0,
            putback_armed_at: -1,
            bounty_armed: false,
            bounty_armed_at: -1,
            active_seconds: 0.0,
            darwinism_decay: 0.0,
            fusion_donor: -1,
            fusion_owner: -1,
            cold_blood_streak: 0,
            triple_threat_period: 0,
            triple_threat_zones: 0,
            takeover_with: -1,
            takeover_by: -1,
            rollup: [[0.0; ROLLUP_COUNTER_FIELDS]; MUTATION_COUNT],
            stats: [0.0; STAT_FIELDS],
            personal_fouls: 0.0,
        });

        battle.teams[team].participants.push(index);
        if kind == PARTICIPANT_KIND_STARTER {
            let participant = &mut battle.participants[index];
            participant.active = true;
            participant.started = true;
        }
    }
    for (side, payroll, target, handle) in apron_specs {
        let apron = if handle > 0 {
            handle
        } else {
            apron_create(side, payroll)
        };
        if apron == 0 {
            return 7;
        }
        battle.aprons.push(apron as usize);
        battle.apron_targets.push(target);
    }
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_participant_count(handle: u32) -> u32 {
    battle_ref(handle).map_or(0, |battle| battle.participants.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_active_count(handle: u32, side: u32) -> u32 {
    battle_ref(handle).map_or(0, |battle| battle.team(side as usize).active.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_active_index(handle: u32, side: u32, slot: u32) -> i32 {
    battle_ref(handle).map_or(-1, |battle| {
        battle
            .team(side as usize)
            .active
            .get(slot as usize)
            .map_or(-1, |index| *index as i32)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_struck_index(handle: u32, side: u32) -> i32 {
    let Some(battle) = battle_ref(handle) else {
        return -1;
    };
    for (position, apron_handle) in battle.aprons.iter().enumerate() {
        let target = battle.apron_targets.get(position).copied().unwrap_or(-1);
        if target < 0 {
            continue;
        }
        let Some(participant) = battle.participants.get(target as usize) else {
            continue;
        };
        if participant.team == side as usize && participant.active {
            let Some(apron) = apron_ref(*apron_handle as u32) else {
                continue;
            };
            if apron.side == side {
                return target;
            }
        }
    }
    -1
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_fill_team_spec(handle: u32, side: u32) -> u32 {
    let Some(battle) = battle_ref(handle) else {
        return 0;
    };
    let scratch = battle_scratch();
    let mut cursor = 0usize;
    let active = &battle.teams[side as usize].active;
    scratch[cursor] = active.len() as f64;
    cursor += 1;
    for index in active {
        let Some(participant) = battle.participants.get(*index) else {
            continue;
        };
        scratch[cursor] = *index as f64;
        cursor += 1;
        scratch[cursor] = participant.height;
        cursor += 1;
        scratch[cursor] = participant.weight;
        cursor += 1;
        scratch[cursor] = participant.wingspan;
        cursor += 1;
        scratch[cursor] = participant.reach;
        cursor += 1;
        scratch[cursor] = participant.baseline_height;
        cursor += 1;
        for value in participant.ratings {
            scratch[cursor] = value;
            cursor += 1;
        }
        for value in participant.tendencies {
            scratch[cursor] = value;
            cursor += 1;
        }
        scratch[cursor] = battle.evidence_mask_of(*index) as f64;
        cursor += 1;
        scratch[cursor] = participant.slot_index as f64;
        cursor += 1;
        scratch[cursor] =
            (1.0 + (HAVOC_WINGSPAN_REBOUND_WEIGHT * participant.wingspan.max(0.0)) / 24.0) as f64;
        cursor += 1;
        scratch[cursor] = 4.0 * participant.reach;
        cursor += 1;
        scratch[cursor] = participant.source_overall;
        cursor += 1;
    }
    cursor as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_install_layout(handle: u32, side: u32, struck: u32, length: u32) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 1;
    };
    let length = length as usize;
    if length > BATTLE_SCRATCH_DOUBLES {
        return 2;
    }
    let data = unsafe {
        core::slice::from_raw_parts(core::ptr::addr_of!(BATTLE_SCRATCH).cast::<f64>(), length)
    };
    let slot = (side as usize) * 2 + struck as usize;
    battle.layouts[slot] = Some(data.to_vec());
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_seed(handle: u32) -> f64 {
    battle_ref(handle).map_or(0.0, |battle| battle.rng_state as f64)
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_seconds(handle: u32) -> f64 {
    battle_ref(handle).map_or(0.0, |battle| battle.seconds)
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_side_points_scalar(handle: u32, side: u32) -> f64 {
    battle_ref(handle).map_or(0.0, |battle| battle.side_points(side as usize))
}

fn battle_active_participant(battle: &Battle, side: usize, slot: usize) -> i32 {
    battle
        .teams
        .get(side)
        .and_then(|team| team.active.get(slot))
        .map_or(-1, |index| *index as i32)
}

fn battle_full_clock(handle: u32, side: usize) -> f64 {
    let Some(battle) = battle_ref(handle) else {
        return 0.0;
    };
    let mut limit: f64 = if battle.active_owner_count(side, MUT_TIME_LORD) > 0 {
        30.0
    } else if battle.active_owner_count(1 - side, MUT_TIME_LORD) > 0 {
        12.0
    } else {
        24.0
    };
    if battle.rushed_extra_side == side as i32 {
        limit = limit.min(HAVOC_EXTRA_POSSESSION_RUSH_SECONDS);
    }
    limit
}

fn battle_rebound_clock(handle: u32, side: usize) -> f64 {
    battle_full_clock(handle, side).min(14.0)
}

fn battle_sync(handle: u32, remaining: f64, clock: Option<f64>) {
    if let Some(battle) = battle_ptr(handle) {
        battle.seconds = remaining;
        battle.clock = clock;
    }
}

fn battle_shot_clock_violation(handle: u32, side: usize, limit: f64, remaining: f64) {
    if let Some(battle) = battle_ptr(handle) {
        battle.seconds = remaining;
        let sequence = battle.push_event(EV_SHOT_CLOCK_VIOLATION);
        let possession = battle.possession_id;
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, possession as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, side as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, limit.max(1.0).round());
    }
}

fn battle_cancel_turnover(handle: u32, offense: usize, handler: usize) -> bool {
    let Some(battle) = battle_ptr(handle) else {
        return false;
    };
    let index = battle_active_participant(battle, offense, handler);
    let Some(participant) = battle.participant(index) else {
        return false;
    };
    if !participant.has(MUT_POSSESSION_REFUND) {
        return false;
    }
    let period = battle.period as usize;
    if period >= 40 {
        return false;
    }
    let Some(participant) = battle.participant_mut(index) else {
        return false;
    };
    if participant.refund_used[period] {
        return false;
    }
    participant.refund_used[period] = true;
    if let Some(counters) = participant.rollup(MUT_POSSESSION_REFUND) {
        counters[ROLLUP_TRIGGERS] += 1.0;
        counters[ROLLUP_TURNOVERS_CANCELLED] += 1.0;
    }
    true
}

fn battle_turnover(handle: u32, offense: usize, handler: usize, cancelled: bool) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let index = battle_active_participant(battle, offense, handler);
    if index < 0 {
        return;
    }
    let sequence = battle.push_event(EV_TURNOVER);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, index as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
    if cancelled {
        let cancelled_sequence = battle.push_event(EV_TURNOVER_CANCELLED);
        battle.set_event(cancelled_sequence, BATTLE_EVENT_PAYLOAD0, index as f64);
        battle.set_event(cancelled_sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
        battle.set_event(cancelled_sequence, BATTLE_EVENT_PAYLOAD2, sequence as f64);
        let refund = battle.push_event(EV_POSSESSION_REFUND);
        battle.set_event(refund, BATTLE_EVENT_PAYLOAD0, index as f64);
        battle.set_event(refund, BATTLE_EVENT_PAYLOAD1, offense as f64);
        battle.set_event(refund, BATTLE_EVENT_PAYLOAD2, sequence as f64);
    }
    if let Some(participant) = battle.participant_mut(index) {
        participant.putback_armed_at = -1;
    }
}

fn battle_steal(handle: u32, defense: usize, stealer: usize) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let index = battle_active_participant(battle, defense, stealer);
    let sequence = battle.push_event(EV_STEAL);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, index as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, defense as f64);
}

fn zone_defense_skill(battle: &Battle, index: usize, zone: usize) -> f64 {
    let Some(participant) = battle.participants.get(index) else {
        return 0.0;
    };
    let ratings = &participant.ratings;
    match zone {
        0 | 1 => ratings[11],
        2 => (ratings[11] + ratings[10]) / 2.0,
        _ => ratings[10],
    }
}

fn zone_defense_weight(battle: &Battle, index: usize, zone: usize) -> f64 {
    ((zone_defense_skill(battle, index, zone) - 45.0) / 35.0).max(0.25)
}

fn position_match_weight(defender_slot: usize, shooter_slot: usize) -> f64 {
    if defender_slot == shooter_slot {
        1.35
    } else {
        1.0
    }
}

fn battle_ensure_coverage(handle: u32, offense: usize, defense: usize) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    if battle.teams[offense].active.len() == 5 && battle.teams[defense].active.len() == 5 {
        battle.coverage.valid = false;
        return;
    }
    if battle.coverage.valid && battle.coverage.possession == battle.possession_id {
        return;
    }
    let offense_active = &battle.teams[offense].active;
    let defense_active = &battle.teams[defense].active;
    let material = format!(
        "havoc-runtime-v1\u{0}{}\u{0}coverage\u{0}{}\u{0}{}",
        battle.seed, battle.possession_id, offense
    );
    let mut rng = derived_rng_state(&material, !battle.internal_rng);
    let mut covered: Vec<bool> = vec![false; battle.participants.len()];
    let mut assignment: Vec<i32> = vec![-1; battle.participants.len()];
    for defender in defense_active {
        let candidates: Vec<usize> = offense_active
            .iter()
            .copied()
            .filter(|shooter| !covered[*shooter])
            .collect();
        if candidates.is_empty() {
            break;
        }
        let weights: Vec<f64> = candidates
            .iter()
            .map(|shooter| {
                let defender_slot = battle
                    .participants
                    .get(*defender)
                    .map_or(0, |participant| participant.slot_index);
                let shooter_slot = battle
                    .participants
                    .get(*shooter)
                    .map_or(0, |participant| participant.slot_index);
                position_match_weight(defender_slot, shooter_slot).max(0.0001)
            })
            .collect();
        let total: f64 = weights.iter().sum();
        let chosen = derived_pick(&mut rng, total, &weights);
        let shooter = candidates[chosen];
        assignment[shooter] = *defender as i32;
        covered[shooter] = true;
    }
    let help: Vec<usize> = defense_active
        .iter()
        .copied()
        .filter(|defender| !assignment.contains(&(*defender as i32)))
        .collect();
    battle.coverage.possession = battle.possession_id;
    battle.coverage.assignment = assignment;
    battle.coverage.help = help;
    battle.coverage.rng_state = rng;
    battle.coverage.valid = true;
}

fn battle_pick_helper(handle: u32, defense: usize, zone: usize) -> i32 {
    let Some(battle) = battle_ptr(handle) else {
        return -1;
    };
    let team_active = &battle.teams[defense].active;
    let mut candidates = [0usize; MAX_UNITS];
    let mut count = 0;
    for &defender in team_active {
        if !battle.coverage.assignment.contains(&(defender as i32)) {
            candidates[count] = defender;
            count += 1;
        }
    }
    if count == 0 {
        count = team_active.len();
        candidates[..count].copy_from_slice(team_active);
    }
    if count == 0 {
        return -1;
    }
    let candidates = &candidates[..count];
    let mut storage = [0.0; MAX_UNITS];
    for (slot, &defender) in candidates.iter().enumerate() {
        storage[slot] = zone_defense_weight(battle, defender, zone);
    }
    let weights = &storage[..count];
    let total: f64 = weights.iter().sum();
    let mut rng = battle.coverage.rng_state;
    let chosen = derived_pick(&mut rng, total, &weights);
    battle.coverage.rng_state = rng;
    candidates[chosen] as i32
}

fn battle_help_pressure(handle: u32, zone: usize) -> f64 {
    let Some(battle) = battle_ref(handle) else {
        return 0.0;
    };
    let mut total = 0.0;
    for defender in &battle.coverage.help {
        let skill = zone_defense_skill(battle, *defender, zone);
        total += 0.01 * (skill.max(0.0) / 100.0).floor();
    }
    total.min(HAVOC_HELP_PRESSURE_CAP)
}

fn battle_plan_shot(
    handle: u32,
    offense: usize,
    defense: usize,
    shooter_slot: usize,
    zone: usize,
    _action: usize,
    passed: bool,
) -> Plan {
    let Some(battle) = battle_ptr(handle) else {
        return Plan::none();
    };
    let shooter_index = battle_active_participant(battle, offense, shooter_slot);
    let Some(shooter) = battle.participant(shooter_index) else {
        return Plan::none();
    };
    let putback = shooter.putback_armed_at >= 0 && !passed;
    let shooter_height = shooter.original_height;
    let shooter_baseline = shooter.baseline_height;
    let shooter_instance = shooter.instance.clone();
    let shooter_ratings = shooter.ratings;
    battle_ensure_coverage(handle, offense, defense);
    let defense_count = battle.teams[defense].active.len();
    let mut defender: i32 = -1;
    let mut contest_scale = 1.0;
    let mut help_pressure = 0.0;
    if battle.coverage.valid {
        let assigned = battle.coverage.assignment[shooter_index as usize];
        if assigned >= 0 {
            defender = assigned;
        } else {
            let helper = battle_pick_helper(handle, defense, zone);
            if helper >= 0 {
                defender = helper;
                contest_scale = HAVOC_UNCOVERED_CONTEST_SCALE;
            }
        }
        help_pressure = battle_help_pressure(handle, zone);
    }
    let interior = zone == 0 || zone == 1;
    let defender_reach = battle
        .participant(defender)
        .map_or(0.0, |participant| participant.reach);
    let contest_point_delta = if interior {
        -HAVOC_CONTEST_REACH_POINTS * defender_reach
    } else {
        0.0
    };
    let block_point_delta = if interior {
        HAVOC_BLOCK_REACH_POINTS * defender_reach
    } else {
        0.0
    };
    let height_feet = ((shooter_height - shooter_baseline) / 12.0).clamp(-2.0, 2.0);
    let finish_delta = if zone == 0 {
        HAVOC_FINISH_HEIGHT_POINTS * height_feet
    } else {
        0.0
    };
    let shot_kind = if zone != 0 {
        0
    } else if putback {
        1
    } else {
        battle.shot_kind_ordinal += 1;
        let material = format!(
            "havoc-runtime-v1\u{0}{}\u{0}shot-kind\u{0}{}\u{0}{}\u{0}{}",
            battle.seed, battle.possession_id, battle.shot_kind_ordinal, shooter_instance
        );
        let mut rng = derived_rng_state(&material, !battle.internal_rng);
        let probability = (HAVOC_DUNK_BASE
            + HAVOC_DUNK_VERTICAL_WEIGHT * (shooter_ratings[17] / 100.0)
            + HAVOC_DUNK_INSIDE_WEIGHT * (shooter_ratings[0] / 100.0)
            + HAVOC_DUNK_HEIGHT_WEIGHT * (shooter_height - 78.0))
            .clamp(0.05, 0.95);
        if derived_next(&mut rng) < probability {
            2
        } else {
            1
        }
    };
    let defender_slot = if defender >= 0 {
        battle.teams[defense]
            .active
            .iter()
            .position(|index| *index as i32 == defender)
            .map_or(-1, |slot| slot as i32)
    } else {
        -1
    };
    let mut plan = Plan::none();
    plan.has = true;
    plan.defender = defender_slot;
    plan.contest_scale = contest_scale;
    plan.contest_delta = contest_point_delta;
    plan.make_delta = finish_delta - help_pressure;
    plan.block_delta = block_point_delta;
    plan.shot_kind = shot_kind;
    plan.putback = putback;
    if plan.defender < 0 {
        for slot in 0..defense_count.min(10) {
            let index = battle.teams[defense].active[slot];
            let reach = battle
                .participants
                .get(index)
                .map_or(0.0, |participant| participant.reach);
            plan.reach_contest[slot] = if interior {
                -HAVOC_CONTEST_REACH_POINTS * reach
            } else {
                0.0
            };
            plan.reach_block[slot] = if interior {
                HAVOC_BLOCK_REACH_POINTS * reach
            } else {
                0.0
            };
        }
    }
    plan
}

fn battle_rollup_trigger(battle: &mut Battle, index: i32, mutation: usize) {
    if let Some(participant) = battle.participant_mut(index) {
        if let Some(counters) = participant.rollup(mutation) {
            counters[ROLLUP_TRIGGERS] += 1.0;
        }
    }
}

fn battle_foul(
    handle: u32,
    fouler_slot: usize,
    fouler_side: usize,
    offense_side: usize,
    shooter_slot: i32,
    shooting: bool,
    made_shot: bool,
    in_bonus: bool,
    zone: i32,
) -> FoulAwards {
    let Some(battle) = battle_ptr(handle) else {
        return FoulAwards::none();
    };
    let fouler_index = battle_active_participant(battle, fouler_side, fouler_slot);
    if fouler_index < 0 {
        return FoulAwards::none();
    }
    let double_owners = battle.active_owners(fouler_side, MUT_DOUBLE_OR_NOTHING);
    let double_free_throws = if double_owners.is_empty() {
        0
    } else {
        HAVOC_DOUBLE_OR_NOTHING_FOUL_FREE_THROWS
    };
    let mut free_throws_awarded = 0usize;
    let mut bonus_attempts = 0usize;
    let mut and_one_shooter: i32 = -1;
    if shooting {
        if made_shot {
            free_throws_awarded = 1;
        } else {
            free_throws_awarded = if zone < 0 {
                2
            } else if zone >= 3 {
                3
            } else {
                2
            };
        }
    } else if in_bonus {
        free_throws_awarded = 2;
    }
    if shooting && shooter_slot >= 0 && made_shot {
        let shooter_index = battle_active_participant(battle, offense_side, shooter_slot as usize);
        if let Some(shooter) = battle.participant(shooter_index) {
            if shooter.has(MUT_AND_ONE_MACHINE) {
                and_one_shooter = shooter_index;
                free_throws_awarded += 1;
                bonus_attempts = 1;
            }
        }
    }
    let technical_free_throws = if battle
        .participant(fouler_index)
        .is_some_and(|value| value.kind == PARTICIPANT_KIND_REPLACEMENT && value.committed_fouls >= HAVOC_PERSONAL_FOUL_LIMIT)
    {
        1
    } else {
        0
    };
    if let Some(fouler) = battle.participant_mut(fouler_index) {
        fouler.committed_fouls += 1;
        fouler.charged_fouls += 1;
    }
    let shooter_instance = if shooter_slot >= 0 {
        battle_active_participant(battle, offense_side, shooter_slot as usize)
    } else {
        -1
    };
    let foul_sequence = battle.push_event(EV_FOUL);
    battle.set_event(foul_sequence, BATTLE_EVENT_PAYLOAD0, fouler_index as f64);
    battle.set_event(foul_sequence, BATTLE_EVENT_PAYLOAD1, fouler_side as f64);
    battle.set_event(foul_sequence, BATTLE_EVENT_PAYLOAD2, shooting as u32 as f64);
    battle.set_event(foul_sequence, BATTLE_EVENT_PAYLOAD3, shooter_instance as f64);
    battle.set_event(foul_sequence, BATTLE_EVENT_PAYLOAD4, free_throws_awarded as f64);
    battle.set_event(foul_sequence, BATTLE_EVENT_PAYLOAD5, technical_free_throws as f64);
    if and_one_shooter >= 0 {
        if let Some(participant) = battle.participant_mut(and_one_shooter) {
            if let Some(counters) = participant.rollup(MUT_AND_ONE_MACHINE) {
                counters[ROLLUP_TRIGGERS] += 1.0;
                counters[ROLLUP_FREE_THROWS] += 1.0;
            }
        }
        let sequence = battle.push_event(EV_AND_ONE_BONUS);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, and_one_shooter as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense_side as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, foul_sequence as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, 1.0);
    }
    if double_free_throws > 0 {
        if let Some(owner) = double_owners.first().copied() {
            if let Some(participant) = battle.participant_mut(owner as i32) {
                if let Some(counters) = participant.rollup(MUT_DOUBLE_OR_NOTHING) {
                    counters[ROLLUP_TRIGGERS] += 1.0;
                    counters[ROLLUP_FREE_THROWS] += double_free_throws as f64;
                }
            }
            let sequence = battle.push_event(EV_DOUBLE_OR_NOTHING_FOUL);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, owner as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, fouler_side as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, foul_sequence as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, double_free_throws as f64);
        }
    }
    if shooting && shooter_slot >= 0 {
        let shooter_index = battle_active_participant(battle, offense_side, shooter_slot as usize);
        let thief = battle
            .participant(shooter_index)
            .is_some_and(|value| value.has(MUT_FOUL_THIEF));
        if thief {
            let mut relief_after: i32 = -1;
            if let Some(shooter) = battle.participant_mut(shooter_index) {
                let drawn = shooter.shooting_fouls_drawn + 1;
                shooter.shooting_fouls_drawn = drawn;
                if drawn % 2 == 0 && shooter.charged_fouls > 0 {
                    shooter.charged_fouls -= 1;
                    relief_after = shooter.charged_fouls;
                    if let Some(counters) = shooter.rollup(MUT_FOUL_THIEF) {
                        counters[ROLLUP_TRIGGERS] += 1.0;
                    }
                }
            }
            if relief_after >= 0 {
                let sequence = battle.push_event(EV_FOUL_RELIEF);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense_side as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, foul_sequence as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, relief_after as f64);
            }
        }
    }
    FoulAwards {
        free_throws: free_throws_awarded,
        bonus_attempts,
        technical: technical_free_throws,
        technical_for_defense: fouler_side == offense_side && !shooting,
        double_or_nothing: double_free_throws,
    }
}

struct FieldGoalValue {
    addends: [(usize, f64); BATTLE_SCORING_MAX_ADDENDS],
    addend_count: usize,
    multipliers: [(usize, f64); BATTLE_SCORING_MAX_MULTIPLIERS],
    multiplier_count: usize,
    contributions: [(usize, f64); BATTLE_SCORING_MAX_CONTRIBUTIONS],
    contribution_count: usize,
    points: f64,
}

fn battle_field_goal_value(
    nominal: f64,
    roulette: Option<f64>,
    four_point_dunk: bool,
    reverse: bool,
    heat_check: bool,
    putback: bool,
    bounty: bool,
    double_or_nothing: bool,
    buzzer: bool,
    cold_blood_bonus: f64,
    triple_threat_bonus: f64,
    three: bool,
) -> FieldGoalValue {
    let mut value = nominal;
    let mut result = FieldGoalValue {
        addends: [(0, 0.0); BATTLE_SCORING_MAX_ADDENDS],
        addend_count: 0,
        multipliers: [(0, 0.0); BATTLE_SCORING_MAX_MULTIPLIERS],
        multiplier_count: 0,
        contributions: [(0, 0.0); BATTLE_SCORING_MAX_CONTRIBUTIONS],
        contribution_count: 0,
        points: 0.0,
    };
    macro_rules! add {
        ($source:expr, $points:expr) => {{
            result.addends[result.addend_count] = ($source, $points);
            result.addend_count += 1;
            result.contributions[result.contribution_count] = ($source, $points);
            result.contribution_count += 1;
            value += $points;
        }};
    }
    if let Some(rolled) = roulette {
        add!(SCORING_SOURCE_ROULETTE, rolled - nominal);
    }
    if reverse {
        add!(SCORING_SOURCE_REVERSE_BASKETBALL, if three { -2.0 } else { 1.0 });
    }
    if cold_blood_bonus > 0.0 {
        add!(SCORING_SOURCE_COLD_BLOODED, cold_blood_bonus);
    }
    if triple_threat_bonus > 0.0 {
        add!(SCORING_SOURCE_TRIPLE_THREAT, triple_threat_bonus);
    }
    macro_rules! multiply {
        ($source:expr, $factor:expr) => {{
            result.multipliers[result.multiplier_count] = ($source, $factor);
            result.multiplier_count += 1;
            result.contributions[result.contribution_count] = ($source, value * ($factor - 1.0));
            result.contribution_count += 1;
            value *= $factor;
        }};
    }
    if heat_check {
        multiply!(SCORING_SOURCE_HEAT_CHECK, 2.0);
    } else if putback {
        multiply!(SCORING_SOURCE_SECOND_CHANCE_JACKPOT, 2.0);
    } else if bounty {
        multiply!(SCORING_SOURCE_THE_BOUNTY, 3.0);
    } else if double_or_nothing {
        multiply!(SCORING_SOURCE_DOUBLE_OR_NOTHING, 2.0);
    } else if buzzer {
        multiply!(SCORING_SOURCE_BUZZER_BANDIT, 2.0);
    }
    if four_point_dunk {
        add!(SCORING_SOURCE_FOUR_POINT_DUNK, 1.0);
    }
    result.points = value;
    result
}

fn battle_field_goal(
    handle: u32,
    offense: usize,
    shooter_slot: usize,
    made: bool,
    three: bool,
    passed: bool,
    shot_kind: usize,
    putback_arg: bool,
    zone: usize,
) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let shooter_index = battle_active_participant(battle, offense, shooter_slot);
    let Some(shooter_state) = battle.participant(shooter_index) else {
        return;
    };
    let instance = shooter_state.instance.clone();
    let has_heat = shooter_state.has(MUT_HEAT_CHECK);
    let has_bounty = shooter_state.has(MUT_THE_BOUNTY);
    let has_four = shooter_state.has(MUT_FOUR_POINT_DUNK);
    let has_cold = shooter_state.has(MUT_COLD_BLOODED);
    let has_roulette = shooter_state.has(MUT_BASKETBALL_ROULETTE);
    let has_triple = shooter_state.has(MUT_TRIPLE_THREAT);
    let heat_before = has_heat && shooter_state.heat_armed;
    let bounty_before = has_bounty && shooter_state.bounty_armed;
    let cold_blood_streak = shooter_state.cold_blood_streak;
    let triple_period = shooter_state.triple_threat_period;
    let triple_zones = shooter_state.triple_threat_zones;
    let shooter_active = shooter_state.active;
    let nominal = if three { 3.0 } else { 2.0 };
    let shot_sequence = battle.push_event(EV_SHOT_ATTEMPT);
    battle.set_event(shot_sequence, BATTLE_EVENT_PAYLOAD0, shooter_index as f64);
    battle.set_event(shot_sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
    battle.set_event(shot_sequence, BATTLE_EVENT_PAYLOAD2, zone as f64);
    battle.set_event(shot_sequence, BATTLE_EVENT_PAYLOAD3, shot_kind as f64);
    battle.set_event(shot_sequence, BATTLE_EVENT_PAYLOAD4, made as u32 as f64);
    battle.set_event(shot_sequence, BATTLE_EVENT_PAYLOAD5, nominal);
    let putback_valid = putback_arg && !passed;
    let putback_arm = battle
        .participant(shooter_index)
        .map_or(-1, |value| value.putback_armed_at);
    if putback_arm >= 0 {
        if let Some(participant) = battle.participant_mut(shooter_index) {
            participant.putback_armed_at = -1;
            if let Some(counters) = participant.rollup(MUT_SECOND_CHANCE_JACKPOT) {
                counters[ROLLUP_TRIGGERS] += 1.0;
            }
        }
    }
    let four_point_dunk = made && shot_kind == 2 && has_four;
    let reverse_owners = battle.active_owners(offense, MUT_REVERSE_BASKETBALL);
    let double_owners = battle.active_owners(offense, MUT_DOUBLE_OR_NOTHING);
    let cold_blood_bonus = if made && has_cold {
        HAVOC_COLD_BLOOD_MAX_BONUS.min(cold_blood_streak as f64)
    } else {
        0.0
    };
    let shot_class: i32 = if three {
        2
    } else if zone == 0 {
        0
    } else if zone == 1 || zone == 2 {
        1
    } else {
        -1
    };
    let triple_threat_completes = made
        && shot_class >= 0
        && has_triple
        && triple_period == battle.period as i32
        && (triple_zones & (1 << shot_class)) == 0
        && triple_zones.count_ones() == 2;
    let triple_threat_bonus = if triple_threat_completes {
        HAVOC_TRIPLE_THREAT_BONUS
    } else {
        0.0
    };
    let shot_clock_tenths = battle
        .clock
        .map_or(-1, |clock| (clock * 10.0).round() as i32);
    let buzzer_qualifies = shooter_active
        && battle
            .participant(shooter_index)
            .is_some_and(|value| value.has(MUT_BUZZER_BANDIT))
        && shot_clock_tenths >= 0
        && shot_clock_tenths <= HAVOC_BUZZER_WINDOW_TENTHS;
    let mut roulette: Option<(i32, i32)> = None;
    if has_roulette {
        let fga = battle
            .participant(shooter_index)
            .map_or(0, |value| value.fga_count + 1);
        if let Some(participant) = battle.participant_mut(shooter_index) {
            participant.fga_count = fga;
        }
        if fga % HAVOC_ROULETTE_EVERY_ATTEMPTS == 0 {
            let material = format!(
                "havoc-runtime-v1\u{0}{}\u{0}roulette\u{0}{}\u{0}{}",
                battle.seed, instance, fga
            );
            let mut rng = derived_rng_state(&material, !battle.internal_rng);
            let rolled = derived_int(&mut rng, 1, 4);
            roulette = Some((fga, rolled));
        }
    }
    let mut scoring_sequence: i32 = -1;
    if made {
        let value = battle_field_goal_value(
            nominal,
            roulette.map(|entry| entry.1 as f64),
            four_point_dunk,
            !reverse_owners.is_empty(),
            heat_before,
            putback_valid,
            bounty_before,
            !double_owners.is_empty(),
            buzzer_qualifies,
            cold_blood_bonus,
            triple_threat_bonus,
            three,
        );
        let mut owner_ids: Vec<usize> = Vec::new();
        let mut attributions: Vec<(i32, usize, f64)> = Vec::new();
        for index in 0..value.contribution_count.min(BATTLE_SCORING_MAX_CONTRIBUTIONS) {
            let (source, points) = value.contributions[index];
            let owners: Vec<usize> =
                if SCORING_SOURCE_OWNER_KIND[source] == SCORING_OWNER_REVERSE {
                    reverse_owners.clone()
                } else if SCORING_SOURCE_OWNER_KIND[source] == SCORING_OWNER_SHOOTER {
                    vec![shooter_index as usize]
                } else {
                    double_owners.clone()
                };
            let Some(primary) = owners.first().copied() else {
                continue;
            };
            if SCORING_SOURCE_ALL_OWNERS[source] {
                for owner in &owners {
                    if !owner_ids.contains(owner) {
                        owner_ids.push(*owner);
                    }
                }
            } else if !owner_ids.contains(&primary) {
                owner_ids.push(primary);
            }
            attributions.push((primary as i32, source, points));
        }
        let mut entry = [0.0; SCORING_FIELDS];
        entry[BATTLE_SCORING_SIDE] = offense as f64;
        entry[BATTLE_SCORING_KIND] = SCORING_KIND_FIELD_GOAL as f64;
        entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
        entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
        entry[BATTLE_SCORING_NOMINAL_POINTS] = nominal;
        entry[BATTLE_SCORING_POINTS] = value.points;
        entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = shot_sequence as f64;
        entry[BATTLE_SCORING_ADDEND_COUNT] = value.addend_count as f64;
        entry[BATTLE_SCORING_MULTIPLIER_COUNT] = value.multiplier_count as f64;
        for index in 0..value.addend_count.min(BATTLE_SCORING_MAX_ADDENDS) {
            let (source, points) = value.addends[index];
            entry[BATTLE_SCORING_ADDENDS + index * 2] = source as f64;
            entry[BATTLE_SCORING_ADDENDS + 1 + index * 2] = points;
        }
        for index in 0..value.multiplier_count.min(BATTLE_SCORING_MAX_MULTIPLIERS) {
            let (source, factor) = value.multipliers[index];
            entry[BATTLE_SCORING_MULTIPLIERS + index * 2] = source as f64;
            entry[BATTLE_SCORING_MULTIPLIERS + 1 + index * 2] = factor;
        }
        entry[BATTLE_SCORING_OWNER_COUNT] = owner_ids.len() as f64;
        for (index, owner) in owner_ids.iter().take(BATTLE_SCORING_MAX_OWNERS).enumerate() {
            entry[BATTLE_SCORING_OWNERS + index] = *owner as f64;
        }
        scoring_sequence = battle.push_scoring(entry) as i32;
        for (owner, source, points) in attributions {
            battle.attribute(owner, source, points);
        }
        if buzzer_qualifies {
            battle_rollup_trigger(battle, shooter_index, MUT_BUZZER_BANDIT);
            let sequence = battle.push_event(EV_BUZZER_BANDIT);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, offense as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, shot_clock_tenths as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD5, scoring_sequence as f64);
        }
    } else {
        if let Some(penalty_owner) = double_owners.first().copied() {
            let opponent = 1 - offense;
            let mut entry = [0.0; SCORING_FIELDS];
            entry[BATTLE_SCORING_SIDE] = opponent as f64;
            entry[BATTLE_SCORING_KIND] = SCORING_KIND_BONUS as f64;
            entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
            entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
            entry[BATTLE_SCORING_POINTS] = HAVOC_DOUBLE_MISS_GIFT;
            entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = shot_sequence as f64;
            entry[BATTLE_SCORING_ADDEND_COUNT] = 1.0;
            entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_DOUBLE_OR_NOTHING as f64;
            entry[BATTLE_SCORING_ADDENDS + 1] = HAVOC_DOUBLE_MISS_GIFT;
            entry[BATTLE_SCORING_OWNER_COUNT] = double_owners.len() as f64;
            for (index, owner) in double_owners.iter().take(BATTLE_SCORING_MAX_OWNERS).enumerate() {
                entry[BATTLE_SCORING_OWNERS + index] = *owner as f64;
            }
            battle.push_scoring(entry);
            battle.attribute(penalty_owner as i32, SCORING_SOURCE_DOUBLE_OR_NOTHING, -HAVOC_DOUBLE_MISS_GIFT);
        }
        if buzzer_qualifies {
            let mut entry = [0.0; SCORING_FIELDS];
            entry[BATTLE_SCORING_SIDE] = offense as f64;
            entry[BATTLE_SCORING_KIND] = SCORING_KIND_ADJUSTMENT as f64;
            entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
            entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
            entry[BATTLE_SCORING_POINTS] = HAVOC_BUZZER_MISS_PENALTY;
            entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = shot_sequence as f64;
            entry[BATTLE_SCORING_ADDEND_COUNT] = 1.0;
            entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_BUZZER_BANDIT as f64;
            entry[BATTLE_SCORING_ADDENDS + 1] = HAVOC_BUZZER_MISS_PENALTY;
            entry[BATTLE_SCORING_OWNER_COUNT] = 1.0;
            entry[BATTLE_SCORING_OWNERS] = shooter_index as f64;
            let penalty_sequence = battle.push_scoring(entry);
            if let Some(participant) = battle.participant_mut(shooter_index) {
                if let Some(counters) = participant.rollup(MUT_BUZZER_BANDIT) {
                    counters[ROLLUP_TRIGGERS] += 1.0;
                    counters[ROLLUP_POINTS_DELTA] += HAVOC_BUZZER_MISS_PENALTY;
                }
            }
            let sequence = battle.push_event(EV_BUZZER_BANDIT);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, offense as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, shot_clock_tenths as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD5, penalty_sequence as f64);
        }
    }
    battle_field_goal_after(
        battle,
        offense,
        shooter_index,
        made,
        shot_sequence,
        scoring_sequence,
        putback_arm,
        putback_valid,
        cold_blood_bonus,
        shot_class,
        triple_threat_completes,
        triple_zones,
        four_point_dunk,
        heat_before,
        has_heat,
        bounty_before,
        roulette,
        nominal,
    );
}

#[allow(clippy::too_many_arguments)]
fn battle_field_goal_after(
    battle: &mut Battle,
    offense: usize,
    shooter_index: i32,
    made: bool,
    shot_sequence: usize,
    scoring_sequence: i32,
    putback_arm: i32,
    putback_valid: bool,
    cold_blood_bonus: f64,
    shot_class: i32,
    triple_threat_completes: bool,
    triple_zones: u8,
    four_point_dunk: bool,
    heat_before: bool,
    has_heat: bool,
    bounty_before: bool,
    roulette: Option<(i32, i32)>,
    nominal: f64,
) {
    if made {
        let mut darwinism_owners = battle.active_owners(0, MUT_BASKETBALL_DARWINISM);
        darwinism_owners.extend(battle.active_owners(1, MUT_BASKETBALL_DARWINISM));
        if let Some(primary) = darwinism_owners.first().copied() {
            let same_team = darwinism_owners
                .iter()
                .any(|owner| battle.participants[*owner].team == offense);
            let reduction = if same_team {
                HAVOC_DARWINISM_OWN_TEAM_REDUCTION
            } else {
                HAVOC_DARWINISM_OPPONENT_REDUCTION
            };
            if let Some(shooter) = battle.participant_mut(shooter_index) {
                shooter.darwinism_decay += reduction;
            }
            for owner in &darwinism_owners {
                if let Some(participant) = battle.participant_mut(*owner as i32) {
                    if let Some(counters) = participant.rollup(MUT_BASKETBALL_DARWINISM) {
                        counters[ROLLUP_TRIGGERS] += 1.0;
                        counters[ROLLUP_RATING_CHANGES] += reduction;
                    }
                }
            }
            let decay = battle
                .participant(shooter_index)
                .map_or(0.0, |participant| participant.darwinism_decay);
            let sequence = battle.push_event(EV_DARWINISM);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, primary as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, battle.participants[primary].team as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, decay);
            battle.darwinism_dirty = true;
        }
    }
    if four_point_dunk {
        battle_rollup_trigger(battle, shooter_index, MUT_FOUR_POINT_DUNK);
        let sequence = battle.push_event(EV_FOUR_POINT_DUNK);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, shooter_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, scoring_sequence.max(0) as f64);
    }
    if putback_arm >= 0 {
        let sequence = battle.push_event(EV_PUTBACK);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, if putback_valid && made { 1.0 } else { 2.0 });
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, putback_arm as f64);
        battle.set_event(
            sequence,
            9,
            if putback_valid && made {
                scoring_sequence as f64
            } else {
                -1.0
            },
        );
    }
    let team_active = battle.teams[offense].active.clone();
    for mate in team_active {
        if mate == shooter_index as usize {
            continue;
        }
        let arm = battle.participants[mate].putback_armed_at;
        if arm < 0 {
            continue;
        }
        battle.participants[mate].putback_armed_at = -1;
        let sequence = battle.push_event(EV_PUTBACK);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 2.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, mate as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, arm as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
    }
    if has_heat {
        if made {
            if heat_before {
                if let Some(participant) = battle.participant_mut(shooter_index) {
                    participant.heat_armed = false;
                    participant.heat_armed_at = -1;
                    participant.fg_streak = 0;
                    if let Some(counters) = participant.rollup(MUT_HEAT_CHECK) {
                        counters[ROLLUP_TRIGGERS] += 1.0;
                    }
                }
                let sequence = battle.push_event(EV_HEAT_CHECK);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, scoring_sequence as f64);
            } else {
                let streak = battle
                    .participant(shooter_index)
                    .map_or(0, |value| value.fg_streak + 1);
                let possession_id = battle.possession_id as i32;
                let mut armed = false;
                if let Some(participant) = battle.participant_mut(shooter_index) {
                    participant.fg_streak = streak;
                    if streak >= HAVOC_HEAT_STREAK_ARMS_AT {
                        participant.heat_armed = true;
                        participant.heat_armed_at = possession_id;
                        armed = true;
                    }
                }
                if armed {
                    battle_rollup_trigger(battle, shooter_index, MUT_HEAT_CHECK);
                    let sequence = battle.push_event(EV_HEAT_CHECK);
                    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
                    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, -1.0);
                }
            }
        } else {
            let was_armed = battle
                .participant(shooter_index)
                .is_some_and(|value| value.heat_armed);
            if let Some(participant) = battle.participant_mut(shooter_index) {
                participant.fg_streak = 0;
                if was_armed {
                    participant.heat_armed = false;
                    participant.heat_armed_at = -1;
                }
            }
            if was_armed {
                let sequence = battle.push_event(EV_HEAT_CHECK);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 2.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, -1.0);
            }
        }
    }
    if made && bounty_before {
        if let Some(participant) = battle.participant_mut(shooter_index) {
            participant.bounty_armed = false;
            participant.bounty_armed_at = -1;
            if let Some(counters) = participant.rollup(MUT_THE_BOUNTY) {
                counters[ROLLUP_TRIGGERS] += 1.0;
            }
        }
        let sequence = battle.push_event(EV_BOUNTY);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, -1.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, scoring_sequence as f64);
    }
    if let Some((ordinal, rolled)) = roulette {
        battle_rollup_trigger(battle, shooter_index, MUT_BASKETBALL_ROULETTE);
        let sequence = battle.push_event(EV_ROULETTE);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, shooter_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, ordinal as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, rolled as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, nominal);
        battle.set_event(
            sequence,
            10,
            if made { scoring_sequence as f64 } else { -1.0 },
        );
    }
    if battle
        .participant(shooter_index)
        .is_some_and(|value| value.has(MUT_COLD_BLOODED))
    {
        if made {
            let streak = battle
                .participant(shooter_index)
                .map_or(0, |value| value.cold_blood_streak);
            if let Some(participant) = battle.participant_mut(shooter_index) {
                participant.cold_blood_streak = 0;
                if let Some(counters) = participant.rollup(MUT_COLD_BLOODED) {
                    counters[ROLLUP_TRIGGERS] += 1.0;
                    counters[ROLLUP_POINTS_DELTA] += cold_blood_bonus;
                }
            }
            if cold_blood_bonus > 0.0 {
                let sequence = battle.push_event(EV_COLD_BLOODED);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, streak as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, scoring_sequence as f64);
            }
        } else {
            let streak = battle
                .participant(shooter_index)
                .map_or(0, |value| value.cold_blood_streak + 1);
            if let Some(participant) = battle.participant_mut(shooter_index) {
                participant.cold_blood_streak = streak;
                if let Some(counters) = participant.rollup(MUT_COLD_BLOODED) {
                    counters[ROLLUP_TRIGGERS] += 1.0;
                }
            }
            let sequence = battle.push_event(EV_COLD_BLOODED);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, streak as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
            if streak % 2 == 0 {
                let opponent = 1 - offense;
                let mut entry = [0.0; SCORING_FIELDS];
                entry[BATTLE_SCORING_SIDE] = opponent as f64;
                entry[BATTLE_SCORING_KIND] = SCORING_KIND_BONUS as f64;
                entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
                entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
                entry[BATTLE_SCORING_POINTS] = HAVOC_COLD_BLOOD_OPPONENT_GIFT;
                entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = shot_sequence as f64;
                entry[BATTLE_SCORING_ADDEND_COUNT] = 1.0;
                entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_COLD_BLOODED as f64;
                entry[BATTLE_SCORING_ADDENDS + 1] = HAVOC_COLD_BLOOD_OPPONENT_GIFT;
                entry[BATTLE_SCORING_OWNER_COUNT] = 1.0;
                entry[BATTLE_SCORING_OWNERS] = shooter_index as f64;
                let gift_sequence = battle.push_scoring(entry);
                if let Some(counters) = battle
                    .participant_mut(shooter_index)
                    .and_then(|participant| participant.rollup(MUT_COLD_BLOODED))
                {
                    counters[ROLLUP_POINTS_DELTA] -= HAVOC_COLD_BLOOD_OPPONENT_GIFT;
                }
                let sequence = battle.push_event(EV_COLD_BLOODED);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 3.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, streak as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, gift_sequence as f64);
            }
        }
    }
    let has_triple = battle
        .participant(shooter_index)
        .is_some_and(|value| value.has(MUT_TRIPLE_THREAT));
    if has_triple {
        let current_period = battle.period as i32;
        let stored_period = battle
            .participant(shooter_index)
            .map_or(0, |value| value.triple_threat_period);
        if current_period != stored_period {
            if let Some(participant) = battle.participant_mut(shooter_index) {
                participant.triple_threat_period = current_period;
                participant.triple_threat_zones = 0;
            }
        }
        let zones = battle
            .participant(shooter_index)
            .map_or(0, |value| value.triple_threat_zones);
        if !made {
            if zones != 0 {
                if let Some(participant) = battle.participant_mut(shooter_index) {
                    participant.triple_threat_zones = 0;
                }
                let sequence = battle.push_event(EV_TRIPLE_THREAT);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 3.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, shot_class as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
            }
        } else if shot_class >= 0 && (zones & (1 << shot_class)) == 0 {
            if triple_threat_completes {
                if let Some(participant) = battle.participant_mut(shooter_index) {
                    participant.triple_threat_zones = 0;
                    if let Some(counters) = participant.rollup(MUT_TRIPLE_THREAT) {
                        counters[ROLLUP_TRIGGERS] += 1.0;
                        counters[ROLLUP_POINTS_DELTA] += HAVOC_TRIPLE_THREAT_BONUS;
                    }
                }
                let sequence = battle.push_event(EV_TRIPLE_THREAT);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, shot_class as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, scoring_sequence as f64);
            } else {
                if let Some(participant) = battle.participant_mut(shooter_index) {
                    participant.triple_threat_zones |= 1 << shot_class;
                }
                let sequence = battle.push_event(EV_TRIPLE_THREAT);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, shot_class as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
            }
        }
    }
    let _ = triple_zones;
}

fn battle_free_throw(handle: u32, side: usize, shooter_slot: usize, made: bool, bonus: bool) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let shooter_index = battle_active_participant(battle, side, shooter_slot);
    let Some(shooter_state) = battle.participant(shooter_index) else {
        return;
    };
    let charity = shooter_state.active && shooter_state.has(MUT_CHARITY_CASINO);
    let attempt_sequence = battle.push_event(EV_FREE_THROW_ATTEMPT);
    battle.set_event(attempt_sequence, BATTLE_EVENT_PAYLOAD0, shooter_index as f64);
    battle.set_event(attempt_sequence, BATTLE_EVENT_PAYLOAD1, side as f64);
    battle.set_event(attempt_sequence, BATTLE_EVENT_PAYLOAD2, made as u32 as f64);
    battle.set_event(attempt_sequence, BATTLE_EVENT_PAYLOAD3, bonus as u32 as f64);
    let double_owners = battle.active_owners(side, MUT_DOUBLE_OR_NOTHING);
    if made {
        let mut entry = [0.0; SCORING_FIELDS];
        entry[BATTLE_SCORING_SIDE] = side as f64;
        entry[BATTLE_SCORING_KIND] = SCORING_KIND_FREE_THROW as f64;
        entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
        entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
        entry[BATTLE_SCORING_NOMINAL_POINTS] = 1.0;
        entry[BATTLE_SCORING_POINTS] = if charity { 3.0 } else { 1.0 };
        entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = attempt_sequence as f64;
        entry[BATTLE_SCORING_ADDEND_COUNT] = if charity { 1.0 } else { 0.0 };
        entry[BATTLE_SCORING_OWNER_COUNT] = if charity { 1.0 } else { 0.0 };
        if charity {
            entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_CHARITY_CASINO as f64;
            entry[BATTLE_SCORING_ADDENDS + 1] = 2.0;
            entry[BATTLE_SCORING_OWNERS] = shooter_index as f64;
        }
        let scoring_sequence = battle.push_scoring(entry);
        if charity {
            battle_rollup_trigger(battle, shooter_index, MUT_CHARITY_CASINO);
            battle.attribute(shooter_index, SCORING_SOURCE_CHARITY_CASINO, 2.0);
            let sequence = battle.push_event(EV_CHARITY_CASINO);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, scoring_sequence as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
        }
    } else {
        if let Some(primary) = double_owners.first().copied() {
            let opponent = 1 - side;
            let mut entry = [0.0; SCORING_FIELDS];
            entry[BATTLE_SCORING_SIDE] = opponent as f64;
            entry[BATTLE_SCORING_KIND] = SCORING_KIND_BONUS as f64;
            entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
            entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
            entry[BATTLE_SCORING_POINTS] = HAVOC_DOUBLE_MISS_GIFT;
            entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = attempt_sequence as f64;
            entry[BATTLE_SCORING_ADDEND_COUNT] = 1.0;
            entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_DOUBLE_OR_NOTHING as f64;
            entry[BATTLE_SCORING_ADDENDS + 1] = HAVOC_DOUBLE_MISS_GIFT;
            entry[BATTLE_SCORING_OWNER_COUNT] = double_owners.len() as f64;
            for (index, owner) in double_owners.iter().take(BATTLE_SCORING_MAX_OWNERS).enumerate() {
                entry[BATTLE_SCORING_OWNERS + index] = *owner as f64;
            }
            battle.push_scoring(entry);
            battle.attribute(primary as i32, SCORING_SOURCE_DOUBLE_OR_NOTHING, -HAVOC_DOUBLE_MISS_GIFT);
        }
        if charity {
            let opponent = 1 - side;
            let mut entry = [0.0; SCORING_FIELDS];
            entry[BATTLE_SCORING_SIDE] = opponent as f64;
            entry[BATTLE_SCORING_KIND] = SCORING_KIND_BONUS as f64;
            entry[BATTLE_SCORING_ACTOR_INDEX] = shooter_index as f64;
            entry[BATTLE_SCORING_BENEFICIARY_INDEX] = -1.0;
            entry[BATTLE_SCORING_POINTS] = 2.0;
            entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = attempt_sequence as f64;
            entry[BATTLE_SCORING_ADDEND_COUNT] = 1.0;
            entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_CHARITY_CASINO as f64;
            entry[BATTLE_SCORING_ADDENDS + 1] = 2.0;
            entry[BATTLE_SCORING_OWNER_COUNT] = 1.0;
            entry[BATTLE_SCORING_OWNERS] = shooter_index as f64;
            let bonus_sequence = battle.push_scoring(entry);
            if let Some(participant) = battle.participant_mut(shooter_index) {
                if let Some(counters) = participant.rollup(MUT_CHARITY_CASINO) {
                    counters[ROLLUP_TRIGGERS] += 1.0;
                    counters[ROLLUP_POINTS_DELTA] -= 2.0;
                }
            }
            let sequence = battle.push_event(EV_CHARITY_CASINO);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, -1.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, bonus_sequence as f64);
        }
    }
}

fn battle_assist(handle: u32, offense: usize, assister_slot: usize, scorer_slot: usize) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let passer_index = battle_active_participant(battle, offense, assister_slot);
    let receiver_index = battle_active_participant(battle, offense, scorer_slot);
    let assist_sequence = battle.push_event(EV_ASSIST);
    battle.set_event(assist_sequence, BATTLE_EVENT_PAYLOAD0, passer_index as f64);
    battle.set_event(assist_sequence, BATTLE_EVENT_PAYLOAD1, receiver_index as f64);
    battle.set_event(assist_sequence, BATTLE_EVENT_PAYLOAD2, offense as f64);
    let golden = battle
        .participant(passer_index)
        .is_some_and(|value| value.has(MUT_GOLDEN_ASSIST));
    if !golden {
        return;
    }
    let count = battle
        .participant(passer_index)
        .map_or(0, |value| value.assist_count + 1);
    if let Some(participant) = battle.participant_mut(passer_index) {
        participant.assist_count = count;
    }
    if count % HAVOC_GOLDEN_ASSIST_EVERY != 0 {
        return;
    }
    battle_rollup_trigger(battle, passer_index, MUT_GOLDEN_ASSIST);
    let mut entry = [0.0; SCORING_FIELDS];
    entry[BATTLE_SCORING_SIDE] = offense as f64;
    entry[BATTLE_SCORING_KIND] = SCORING_KIND_ADJUSTMENT as f64;
    entry[BATTLE_SCORING_ACTOR_INDEX] = passer_index as f64;
    entry[BATTLE_SCORING_BENEFICIARY_INDEX] = receiver_index as f64;
    entry[BATTLE_SCORING_POINTS] = 1.0;
    entry[BATTLE_SCORING_ORIGINAL_EVENT_SEQUENCE] = assist_sequence as f64;
    entry[BATTLE_SCORING_ADDEND_COUNT] = 1.0;
    entry[BATTLE_SCORING_ADDENDS] = SCORING_SOURCE_GOLDEN_ASSIST as f64;
    entry[BATTLE_SCORING_ADDENDS + 1] = 1.0;
    entry[BATTLE_SCORING_OWNER_COUNT] = 1.0;
    entry[BATTLE_SCORING_OWNERS] = passer_index as f64;
    let scoring_sequence = battle.push_scoring(entry);
    battle.attribute(passer_index, SCORING_SOURCE_GOLDEN_ASSIST, 1.0);
    let sequence = battle.push_event(EV_GOLDEN_ASSIST);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, passer_index as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, scoring_sequence as f64);
}

fn battle_rebound(handle: u32, side: usize, rebounder_slot: usize, offensive: bool) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let index = battle_active_participant(battle, side, rebounder_slot);
    let rebounder_sequence = battle.push_event(EV_REBOUND);
    battle.set_event(rebounder_sequence, BATTLE_EVENT_PAYLOAD0, index as f64);
    battle.set_event(rebounder_sequence, BATTLE_EVENT_PAYLOAD1, side as f64);
    battle.set_event(rebounder_sequence, BATTLE_EVENT_PAYLOAD2, offensive as u32 as f64);
    if !offensive {
        return;
    }
    let Some(participant) = battle.participant(index) else {
        return;
    };
    let has_loop = participant.has(MUT_REBOUND_LOOP);
    let has_jackpot = participant.has(MUT_SECOND_CHANCE_JACKPOT);
    if has_loop {
        let count = participant.rebound_loop_count + 1;
        if let Some(participant) = battle.participant_mut(index) {
            participant.rebound_loop_count = count;
        }
        if count % HAVOC_REBOUND_LOOP_EVERY == 0 {
            if let Some(participant) = battle.participant_mut(index) {
                if let Some(counters) = participant.rollup(MUT_REBOUND_LOOP) {
                    counters[ROLLUP_TRIGGERS] += 1.0;
                    counters[ROLLUP_EXTRA_EARNED] += 1.0;
                }
            }
            let sequence = battle.push_event(EV_REBOUND_LOOP);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, side as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, count as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, 1.0);
            battle.teams[side].extra_queue.push(index);
            let queued = battle.push_event(EV_EXTRA_POSSESSION);
            battle.set_event(queued, BATTLE_EVENT_PAYLOAD0, 0.0);
            battle.set_event(queued, BATTLE_EVENT_PAYLOAD1, index as f64);
            battle.set_event(queued, BATTLE_EVENT_PAYLOAD2, side as f64);
            battle.set_event(queued, BATTLE_EVENT_PAYLOAD3, -1.0);
        }
    }
    if has_jackpot {
        if let Some(participant) = battle.participant_mut(index) {
            participant.putback_armed_at = rebounder_sequence as i32;
        }
        let sequence = battle.push_event(EV_PUTBACK);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, rebounder_sequence as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
    }
}

fn battle_bounty_target(battle: &Battle, side: usize) -> i32 {
    let opponent = 1 - side;
    let starters: Vec<usize> = battle.teams[opponent]
        .participants
        .iter()
        .copied()
        .filter(|index| battle.participants[*index].kind == PARTICIPANT_KIND_STARTER)
        .collect();
    ranked_battle_starters(battle, &starters)
        .first()
        .map_or(-1, |index| *index as i32)
}

fn ranked_battle_starters(battle: &Battle, starters: &[usize]) -> Vec<usize> {
    let mut ranked = starters.to_vec();
    ranked.sort_by(|left, right| {
        let a = &battle.participants[*left];
        let b = &battle.participants[*right];
        b.source_overall
            .partial_cmp(&a.source_overall)
            .unwrap_or(core::cmp::Ordering::Equal)
            .then_with(|| {
                let av = if a.version.is_empty() {
                    &a.player_id
                } else {
                    &a.version
                };
                let bv = if b.version.is_empty() {
                    &b.player_id
                } else {
                    &b.version
                };
                av.cmp(bv)
            })
            .then_with(|| a.instance.cmp(&b.instance))
    });
    ranked
}

fn battle_block(handle: u32, defense: usize, blocker_slot: usize, shooter_slot: usize) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let blocker_index = battle_active_participant(battle, defense, blocker_slot);
    let shooter_index = battle_active_participant(battle, 1 - defense, shooter_slot);
    let sequence = battle.push_event(EV_BLOCK);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, blocker_index as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, shooter_index as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, defense as f64);
    let has_bounty = battle
        .participant(blocker_index)
        .is_some_and(|value| value.has(MUT_THE_BOUNTY) && !value.bounty_armed);
    if !has_bounty {
        return;
    }
    let target = battle_bounty_target(battle, defense);
    if target >= 0 && shooter_index == target {
        let possession_id = battle.possession_id as i32;
        if let Some(participant) = battle.participant_mut(blocker_index) {
            participant.bounty_armed = true;
            participant.bounty_armed_at = possession_id;
            if let Some(counters) = participant.rollup(MUT_THE_BOUNTY) {
                counters[ROLLUP_TRIGGERS] += 1.0;
            }
        }
        let sequence = battle.push_event(EV_BOUNTY);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, blocker_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, defense as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, shooter_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
    }
}

fn battle_pass_intercepted(handle: u32, offense: usize, passer: usize, defender: usize) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let passer_index = battle_active_participant(battle, offense, passer);
    let defender_index = battle_active_participant(battle, 1 - offense, defender);
    let passer_id = battle
        .participant(passer_index)
        .map_or(String::new(), |p| p.player_id.clone());
    let defender_id = battle
        .participant(defender_index)
        .map_or(String::new(), |p| p.player_id.clone());
    for apron_handle in battle.aprons.clone() {
        if apron_record_interception(apron_handle as u32) == 0 {
            if let Some(fact) = apron_mut(apron_handle as u32).and_then(|s| s.facts.last_mut()) {
                fact.passer = passer_id.clone();
                fact.defender = defender_id.clone();
            }
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn apron_fact_player_ptr(handle: u32, index: u32, defender: u32) -> *const u8 {
    apron_ref(handle)
        .and_then(|s| s.facts.get(index as usize))
        .map_or(core::ptr::null(), |f| {
            if defender != 0 {
                f.defender.as_ptr()
            } else {
                f.passer.as_ptr()
            }
        })
}
#[unsafe(no_mangle)]
pub extern "C" fn apron_fact_player_len(handle: u32, index: u32, defender: u32) -> usize {
    apron_ref(handle)
        .and_then(|s| s.facts.get(index as usize))
        .map_or(0, |f| {
            if defender != 0 {
                f.defender.len()
            } else {
                f.passer.len()
            }
        })
}

fn battle_rebuild_profiles(handle: u32) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let count = battle.participants.len();
    for index in 0..count {
        let (team, kind, donor_base, owner_base) = {
            let participant = &battle.participants[index];
            let donor = if participant.fusion_donor >= 0 {
                battle
                    .participants
                    .get(participant.fusion_donor as usize)
                    .map(|value| (value.base_ratings, value.active))
            } else {
                None
            };
            let owner = if participant.fusion_owner >= 0 {
                battle
                    .participants
                    .get(participant.fusion_owner as usize)
                    .map(|value| value.active)
            } else {
                None
            };
            (participant.team, participant.kind, donor, owner)
        };
        let equalizer = {
            let other = 1 - team;
            battle.teams.get(other).is_some_and(|value| {
                value
                    .active
                    .iter()
                    .any(|owner| battle.participants[*owner].has(MUT_THE_GREAT_EQUALIZER))
            })
        };
        let participant = &battle.participants[index];
        let mut ratings = participant.base_ratings;
        let mut tendencies = participant.base_tendencies;
        let mut height = participant.height;
        if let Some((donor_ratings, donor_active)) = donor_base {
            if donor_active {
                for field in 0..RATING_COUNT {
                    ratings[field] = ratings[field].max(donor_ratings[field]);
                }
                tendencies[0] = 99.0;
            }
        } else if owner_base == Some(true) {
            for field in 0..RATING_COUNT {
                ratings[field] = 40.0;
            }
        }
        if participant.swap_with >= 0 {
            if let Some(target) = battle.participants.get(participant.swap_with as usize) {
                ratings = target.source_ratings;
                tendencies = target.source_tendencies;
            }
        } else if participant.swapped_by >= 0 {
            if let Some(owner) = battle.participants.get(participant.swapped_by as usize) {
                ratings = owner.source_ratings;
                tendencies = owner.source_tendencies;
            }
        }
        if participant.takeover_with >= 0 {
            if let Some(target) = battle.participants.get(participant.takeover_with as usize) {
                ratings = target.base_ratings;
                tendencies = target.base_tendencies;
            }
        } else if participant.takeover_by >= 0 {
            if let Some(owner) = battle.participants.get(participant.takeover_by as usize) {
                ratings = owner.base_ratings;
                tendencies = owner.base_tendencies;
            }
        }
        if battle.teams[team].centers_owner >= 0 && kind != PARTICIPANT_KIND_CLONE {
            height = 87.0;
            ratings[16] = ratings[16].max(95.0);
            ratings[11] = ratings[11].max(95.0);
            ratings[8] = ratings[8].max(95.0);
            ratings[9] = ratings[9].max(95.0);
            ratings[15] = ratings[15].min(35.0);
            ratings[5] = ratings[5].min(35.0);
            ratings[3] = ratings[3].min(40.0);
        }
        if participant.darwinism_decay > 0.0 {
            for field in 0..5 {
                ratings[field] = (ratings[field] - participant.darwinism_decay).max(0.0);
            }
        }
        if equalizer {
            for value in ratings.iter_mut() {
                *value = value.min(85.0);
            }
        }
        let evidence_mask = battle_evidence_mask_for(&battle.participants, index);
        let participant = &mut battle.participants[index];
        participant.ratings = ratings;
        participant.tendencies = tendencies;
        participant.height = height;
        participant.evidence_mask = evidence_mask;
    }
}

fn battle_evidence_mask_for(participants: &[Participant], index: usize) -> u16 {
    let Some(participant) = participants.get(index) else {
        return 0;
    };
    if participant.swap_with >= 0 || participant.swapped_by >= 0 {
        return ALL_CHANNELS;
    }
    if participant.fusion_donor >= 0 {
        return ALL_CHANNELS;
    }
    if participant.fusion_owner >= 0 {
        if participants
            .get(participant.fusion_owner as usize)
            .is_some_and(|owner| owner.active)
        {
            return ALL_CHANNELS;
        }
    }
    if participant.darwinism_decay > 0.0 {
        return participant.authority | DARWINISM_CHANNELS;
    }
    participant.authority
}

fn battle_rebuild_active(handle: u32) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    for side in 0..2 {
        let mut active: Vec<usize> = Vec::new();
        for slot in 0..5 {
            if let Some(index) = battle.teams[side]
                .participants
                .iter()
                .copied()
                .find(|index| {
                    let participant = &battle.participants[*index];
                    participant.active && participant.kind != PARTICIPANT_KIND_CLONE && participant.slot_index == slot
                })
            {
                active.push(index);
            }
        }
        for index in battle.teams[side].participants.clone() {
            let participant = &battle.participants[index];
            if participant.active && participant.kind == PARTICIPANT_KIND_CLONE {
                active.push(index);
            }
        }
        battle.teams[side].active = active;
    }
}

fn battle_rebuild_all(handle: u32) {
    battle_rebuild_active(handle);
    battle_rebuild_profiles(handle);
    battle_rebuild_active(handle);
}

fn battle_recompute_equalizer(handle: u32, tipoff: bool) -> bool {
    let Some(battle) = battle_ptr(handle) else {
        return false;
    };
    let mut changed = false;
    for side in 0..2 {
        let owners = battle.active_owners(side, MUT_THE_GREAT_EQUALIZER);
        if owners.is_empty() {
            continue;
        }
        let mut capped: Vec<String> = battle.teams[1 - side]
            .active
            .iter()
            .map(|index| battle.participants[*index].instance.clone())
            .collect();
        capped.sort();
        if !tipoff && capped == battle.last_capped[side] {
            continue;
        }
        battle.last_capped[side] = capped.clone();
        changed = true;
        let owner = owners[0];
        battle_rollup_trigger(battle, owner as i32, MUT_THE_GREAT_EQUALIZER);
        let sequence = battle.push_event(EV_GREAT_EQUALIZER);
        battle.set_event(
            sequence,
            BATTLE_EVENT_PAYLOAD0,
            if battle.equalizer_applied[side] {
                1.0
            } else {
                0.0
            },
        );
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, capped.len().min(10) as f64);
        for (index, id) in capped.iter().take(10).enumerate() {
            let participant_index = battle
                .participants
                .iter()
                .position(|participant| participant.instance == *id)
                .unwrap_or(0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3 + index, participant_index as f64);
        }
        battle.equalizer_applied[side] = true;
    }
    changed
}

fn battle_recompute_time_lord(handle: u32, owner_exit: bool) -> bool {
    let Some(battle) = battle_ptr(handle) else {
        return false;
    };
    let limits = [battle_full_clock(handle, 0), battle_full_clock(handle, 1)];
    if limits == battle.last_time_lord {
        return false;
    }
    let previous = battle.last_time_lord;
    battle.last_time_lord = limits;
    for side in 0..2 {
        if limits[side] == previous[side] {
            continue;
        }
        let sequence = battle.push_event(EV_TIME_LORD);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, side as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, limits[side]);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, limits[side].min(14.0));
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, if owner_exit { 1.0 } else { 0.0 });
        if owner_exit {
            if let Some(clock) = battle.clock {
                battle.clock = Some(clock.min(limits[side]));
            }
        }
    }
    true
}

fn battle_end_powers_for(battle: &mut Battle, index: usize) {
    let side = battle.participants[index].team;
    {
        let participant = &mut battle.participants[index];
        participant.heat_armed = false;
        participant.heat_armed_at = -1;
        participant.fg_streak = 0;
        participant.bounty_armed = false;
        participant.bounty_armed_at = -1;
        participant.putback_armed_at = -1;
        participant.cold_blood_streak = 0;
        participant.triple_threat_zones = 0;
    }
    if battle.teams[side].centers_owner == index as i32 {
        battle.teams[side].centers_owner = -1;
    }
    let donor = battle.participants[index].fusion_donor;
    if donor >= 0 {
        if let Some(participant) = battle.participant_mut(index as i32) {
            participant.fusion_donor = -1;
        }
        if let Some(value) = battle.participant_mut(donor) {
            value.fusion_owner = -1;
        }
        let sequence = battle.push_event(EV_FUSION_DANCE);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, donor as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, side as f64);
    }
    let swap = battle.participants[index].swap_with;
    if swap >= 0 {
        if let Some(participant) = battle.participant_mut(index as i32) {
            participant.swap_with = -1;
        }
        if let Some(value) = battle.participant_mut(swap) {
            value.swapped_by = -1;
        }
        let sequence = battle.push_event(EV_BODY_SNATCHER);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, swap as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, side as f64);
    }
}

fn battle_remove_clone(battle: &mut Battle, team: usize, owner: i32, fouled_out: bool) {
    let clone = battle.teams[team]
        .participants
        .iter()
        .copied()
        .find(|index| {
            let participant = &battle.participants[*index];
            participant.kind == PARTICIPANT_KIND_CLONE && participant.owner == owner && participant.active
        });
    let Some(clone) = clone else {
        return;
    };
    battle.participants[clone].active = false;
    battle.participants[clone].clone_exited = true;
    let sequence = battle.push_event(EV_CLONE);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, clone as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, team as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, if fouled_out { 1.0 } else { 0.0 });
}

fn battle_process_exits_inner(battle: &mut Battle) -> bool {
    let mut changed = false;
    for team_index in 0..2 {
        for index in battle.teams[team_index].participants.clone() {
            let (active, charged, kind, replaced, owner) = {
                let participant = &battle.participants[index];
                (
                    participant.active,
                    participant.charged_fouls,
                    participant.kind,
                    participant.replaced,
                    participant.owner,
                )
            };
            if !active || charged < HAVOC_PERSONAL_FOUL_LIMIT {
                continue;
            }
            if kind == PARTICIPANT_KIND_STARTER && !replaced {
                let replacement =
                    battle.teams[team_index]
                        .participants
                        .iter()
                        .copied()
                        .find(|candidate| {
                            let participant = &battle.participants[*candidate];
                            participant.kind == PARTICIPANT_KIND_REPLACEMENT && participant.owner == index as i32
                        });
                battle.participants[index].active = false;
                battle.participants[index].replaced = true;
                let in_index = if let Some(replacement) = replacement {
                    battle.participants[replacement].active = true;
                    battle.participants[replacement].started = true;
                    replacement
                } else {
                    index
                };
                let sequence = battle.push_event(EV_SUBSTITUTION);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, in_index as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, 0.0);
                battle_end_powers_for(battle, index);
                battle_remove_clone(battle, team_index, index as i32, false);
                changed = true;
            } else if kind == PARTICIPANT_KIND_CLONE {
                battle_remove_clone(battle, team_index, owner, true);
                changed = true;
            }
        }
    }
    changed
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_tipoff(handle: u32) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 1;
    };
    for side in 0..2 {
        for index in battle.teams[side].participants.clone() {
            let (kind, owner) = {
                let participant = &battle.participants[index];
                (participant.kind, participant.owner)
            };
            if kind != PARTICIPANT_KIND_CLONE || owner < 0 {
                continue;
            }
            let owner_active = battle.participant(owner).is_some_and(|value| value.active);
            let owner_has_clone = battle
                .participant(owner)
                .is_some_and(|value| value.has(MUT_CLONE_ARMY));
            if !owner_active || !owner_has_clone {
                continue;
            }
            battle.participants[index].active = true;
            battle.participants[index].started = true;
            battle_rollup_trigger(battle, owner, MUT_CLONE_ARMY);
            let sequence = battle.push_event(EV_CLONE);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, index as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, side as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
        }
    }
    for side in 0..2 {
        let owner = battle.teams[side]
            .participants
            .iter()
            .copied()
            .find(|index| {
                let participant = &battle.participants[*index];
                participant.kind == PARTICIPANT_KIND_STARTER && participant.has(MUT_FUSION_DANCE)
            });
        let Some(owner) = owner else { continue };
        let starters: Vec<usize> = battle.teams[side]
            .participants
            .iter()
            .copied()
            .filter(|index| {
                let participant = &battle.participants[*index];
                participant.kind == PARTICIPANT_KIND_STARTER && *index != owner
            })
            .collect();
        let donor = {
            let mut ranked = starters.clone();
            ranked.sort_by(|left, right| {
                let a = &battle.participants[*left];
                let b = &battle.participants[*right];
                b.source_overall
                    .partial_cmp(&a.source_overall)
                    .unwrap_or(core::cmp::Ordering::Equal)
                    .then_with(|| a.slot_index.cmp(&b.slot_index))
            });
            ranked.first().copied()
        };
        let Some(donor) = donor else { continue };
        battle.participants[owner].fusion_donor = donor as i32;
        battle.participants[donor].fusion_owner = owner as i32;
        battle_rollup_trigger(battle, owner as i32, MUT_FUSION_DANCE);
        let sequence = battle.push_event(EV_FUSION_DANCE);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, donor as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, side as f64);
    }
    for side in 0..2 {
        let opponents: Vec<usize> = battle.teams[1 - side]
            .participants
            .iter()
            .copied()
            .filter(|index| battle.participants[*index].kind == PARTICIPANT_KIND_STARTER)
            .collect();
        let ranked = ranked_battle_starters(battle, &opponents);
        let owners: Vec<usize> = battle.teams[side]
            .participants
            .iter()
            .copied()
            .filter(|index| {
                let participant = &battle.participants[*index];
                participant.kind == PARTICIPANT_KIND_STARTER && participant.has(MUT_BODY_SNATCHER)
            })
            .collect();
        for (ordinal, owner) in owners.iter().enumerate() {
            let Some(target) = ranked.get(ordinal).copied() else {
                continue;
            };
            battle.participants[*owner].swap_with = target as i32;
            battle.participants[target].swapped_by = *owner as i32;
            battle_rollup_trigger(battle, *owner as i32, MUT_BODY_SNATCHER);
            let sequence = battle.push_event(EV_BODY_SNATCHER);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, *owner as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, target as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, side as f64);
        }
        let takeover_owner = battle.teams[side]
            .participants
            .iter()
            .copied()
            .find(|index| {
                let participant = &battle.participants[*index];
                participant.kind == PARTICIPANT_KIND_STARTER && participant.has(MUT_HOSTILE_TAKEOVER)
            });
        if let Some(owner) = takeover_owner {
            let own_starters: Vec<usize> = battle.teams[side]
                .participants
                .iter()
                .copied()
                .filter(|index| battle.participants[*index].kind == PARTICIPANT_KIND_STARTER)
                .collect();
            let mut lowest = own_starters.clone();
            lowest.sort_by(|left, right| {
                let a = &battle.participants[*left];
                let b = &battle.participants[*right];
                a.source_overall
                    .partial_cmp(&b.source_overall)
                    .unwrap_or(core::cmp::Ordering::Equal)
                    .then_with(|| {
                        let av = if a.version.is_empty() {
                            &a.player_id
                        } else {
                            &a.version
                        };
                        let bv = if b.version.is_empty() {
                            &b.player_id
                        } else {
                            &b.version
                        };
                        av.cmp(bv)
                    })
                    .then_with(|| a.instance.cmp(&b.instance))
            });
            let from = lowest.first().copied();
            let to = ranked.first().copied();
            if let (Some(from), Some(to)) = (from, to) {
                battle.participants[from].takeover_with = to as i32;
                battle.participants[to].takeover_by = from as i32;
                battle_rollup_trigger(battle, owner as i32, MUT_HOSTILE_TAKEOVER);
                let sequence = battle.push_event(EV_HOSTILE_TAKEOVER);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, from as f64);
                battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, to as f64);
            }
        }
    }
    for side in 0..2 {
        let owner = battle.teams[side]
            .participants
            .iter()
            .copied()
            .find(|index| {
                let participant = &battle.participants[*index];
                participant.kind == PARTICIPANT_KIND_STARTER && participant.has(MUT_OOPS_ALL_CENTERS)
            });
        let Some(owner) = owner else { continue };
        battle.teams[side].centers_owner = owner as i32;
        let mut resized: Vec<String> = battle.teams[side]
            .participants
            .iter()
            .copied()
            .filter(|index| battle.participants[*index].kind == PARTICIPANT_KIND_STARTER)
            .map(|index| battle.participants[index].instance.clone())
            .collect();
        resized.sort();
        battle_rollup_trigger(battle, owner as i32, MUT_OOPS_ALL_CENTERS);
        let sequence = battle.push_event(EV_OOPS_ALL_CENTERS);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 0.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, resized.len().min(10) as f64);
        for (index, id) in resized.iter().take(10).enumerate() {
            let participant_index = battle
                .participants
                .iter()
                .position(|participant| participant.instance == *id)
                .unwrap_or(0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4 + index, participant_index as f64);
        }
    }
    battle_rebuild_all(handle);
    battle_recompute_equalizer(handle, true);
    battle_recompute_time_lord(handle, false);
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_open(handle: u32) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 2;
    };
    battle.period = 1;
    battle.period_fouls = [0.0, 0.0];
    battle.possession_start = 0;
    battle.seconds = 0.0;
    battle.clock = None;
    battle.teams[0].period_points = vec![0.0];
    battle.teams[1].period_points = vec![0.0];
    battle.open = true;
    let offense = if battle.internal_rng {
        if internal_chance(&mut battle.rng_state, 0.5) {
            0
        } else {
            1
        }
    } else {
        unsafe { if rng_chance(0.5) != 0 { 0 } else { 1 } }
    };
    let event = battle.push_event(EV_PERIOD_START);
    battle.set_event(event, BATTLE_EVENT_CLOCK_SECONDS, 0.0);
    offense
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_begin_period(handle: u32, period: u32, _seconds: f64) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 1;
    };
    battle.period = period;
    battle.period_fouls = [0.0, 0.0];
    battle.clock = None;
    battle.possession_start = 0;
    battle.teams[0].period_points.push(0.0);
    battle.teams[1].period_points.push(0.0);
    let event = battle.push_event(EV_PERIOD_START);
    battle.set_event(event, BATTLE_EVENT_CLOCK_SECONDS, 0.0);
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_end_period(handle: u32) -> f64 {
    let Some(battle) = battle_ptr(handle) else {
        return 0.0;
    };
    let home = battle.side_points(0);
    let away = battle.side_points(1);
    let sequence = battle.push_event(EV_PERIOD_END);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, home);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, away);
    home - away
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_begin_possession(handle: u32, possession_id: u32, offense: u32) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 1;
    };
    battle.possession_id = possession_id;
    battle.shot_kind_ordinal = 0;

    battle.coverage.valid = false;
    let sequence = battle.push_event(EV_POSSESSION_START);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, possession_id as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, offense as f64);
    let aprons = battle.aprons.clone();
    for apron in aprons {
        apron_begin(apron as u32, offense);
    }
    for team_index in 0..2 {
        for index in battle.teams[team_index].participants.clone() {
            let participant = &battle.participants[index];
            if participant.heat_armed && participant.heat_armed_at >= 0 {
                if possession_id as i32 - participant.heat_armed_at >= HAVOC_HEAT_EXPIRY_POSSESSIONS
                {
                    battle.participants[index].heat_armed = false;
                    battle.participants[index].heat_armed_at = -1;
                    battle.participants[index].fg_streak = 0;
                    let event = battle.push_event(EV_HEAT_CHECK);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD0, 2.0);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD1, index as f64);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD2, team_index as f64);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD3, -1.0);
                }
            }
            let participant = &battle.participants[index];
            if participant.bounty_armed && participant.bounty_armed_at >= 0 {
                if possession_id as i32 - participant.bounty_armed_at
                    >= HAVOC_BOUNTY_EXPIRY_POSSESSIONS
                {
                    battle.participants[index].bounty_armed = false;
                    battle.participants[index].bounty_armed_at = -1;
                    let event = battle.push_event(EV_BOUNTY);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD0, 2.0);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD1, index as f64);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD2, team_index as f64);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD3, -1.0);
                    battle.set_event(event, BATTLE_EVENT_PAYLOAD4, -1.0);
                }
            }
        }
    }
    0
}

fn battle_end_possession_inner(handle: u32, offense: usize) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    let team_index = offense;
    let active = battle.teams[team_index].active.clone();
    for index in active {
        let arm = battle.participants[index].putback_armed_at;
        if arm < 0 {
            continue;
        }
        battle.participants[index].putback_armed_at = -1;
        let sequence = battle.push_event(EV_PUTBACK);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 2.0);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, team_index as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, arm as f64);
        battle.set_event(sequence, BATTLE_EVENT_PAYLOAD4, -1.0);
    }
    battle.coverage.valid = false;
    battle.rushed_extra_side = -1;
    let aprons = battle.aprons.clone();
    for apron in aprons {
        apron_end(apron as u32);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_end_possession(handle: u32, offense: u32) {
    battle_end_possession_inner(handle, offense as usize);
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_boundary(handle: u32) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 0;
    };
    let changed = battle_process_exits_inner(battle);
    let equalizer_changed = battle_recompute_equalizer(handle, false);
    let _time_lord_changed = battle_recompute_time_lord(handle, true);
    let darwinism_changed = battle.darwinism_dirty;
    battle.darwinism_dirty = false;
    if changed || equalizer_changed || darwinism_changed {
        battle_rebuild_all(handle);
        1
    } else {
        0
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_expire_extra(handle: u32) {
    let Some(battle) = battle_ptr(handle) else {
        return;
    };
    for side in 0..2 {
        while let Some(owner) = battle.teams[side].extra_queue.first().copied() {
            battle.teams[side].extra_queue.remove(0);
            if let Some(participant) = battle.participant_mut(owner) {
                if let Some(counters) = participant.rollup(MUT_REBOUND_LOOP) {
                    counters[ROLLUP_EXTRA_EXPIRED] += 1.0;
                }
            }
            let sequence = battle.push_event(EV_EXTRA_POSSESSION);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 2.0);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
            battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, -1.0);
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_consume_extra(handle: u32, side: u32) -> i32 {
    let Some(battle) = battle_ptr(handle) else {
        return -1;
    };
    let side = side as usize;
    if battle.teams[side].extra_queue.is_empty() {
        return -1;
    }
    let owner = battle.teams[side].extra_queue.remove(0);
    if let Some(participant) = battle.participant_mut(owner) {
        if let Some(counters) = participant.rollup(MUT_REBOUND_LOOP) {
            counters[ROLLUP_EXTRA_USED] += 1.0;
        }
    }
    battle.rushed_extra_side = side as i32;
    let sequence = battle.push_event(EV_EXTRA_POSSESSION);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, 1.0);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, owner as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, side as f64);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD3, battle.possession_id as f64 + 1.0);
    owner
}

fn battle_struck_for_side(battle: &Battle, side: usize) -> bool {
    let target = battle_struck_index_from(battle, side);
    if target < 0 {
        return false;
    }
    let target = &battle.participants[target as usize];
    if battle.teams[side]
        .active
        .iter()
        .filter(|index| {
            let p = &battle.participants[**index];
            p.player_id == target.player_id && p.version == target.version
        })
        .count()
        != 1
    {
        return false;
    }
    for apron_handle in battle.aprons.iter() {
        let Some(apron) = apron_ref(*apron_handle as u32) else {
            continue;
        };
        if apron.side == side as u32 && apron.active && apron.strike {
            return true;
        }
    }
    false
}

fn battle_struck_index_from(battle: &Battle, side: usize) -> i32 {
    for (position, apron_handle) in battle.aprons.iter().enumerate() {
        let target = battle.apron_targets.get(position).copied().unwrap_or(-1);
        if target < 0 {
            continue;
        }
        let Some(participant) = battle.participants.get(target as usize) else {
            continue;
        };
        if participant.team == side && participant.active {
            let Some(apron) = apron_ref(*apron_handle as u32) else {
                continue;
            };
            if apron.side == side as u32 {
                return target;
            }
        }
    }
    -1
}

fn battle_kill_layout(battle: &mut Battle, side: usize, struck: bool) -> Vec<f64> {
    battle.layouts[side * 2 + struck as usize]
        .take()
        .unwrap_or_default()
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_required_layout(handle: u32, side: u32) -> u32 {
    let Some(battle) = battle_ref(handle) else {
        return 0;
    };
    battle_struck_for_side(battle, side as usize) as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_trip(handle: u32, offense: u32, seconds: f64) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 0xffff_ffff;
    };
    let offense = offense as usize;
    if offense > 1 {
        return 0xffff_ffff;
    }
    let defense = 1 - offense;
    if battle.teams[offense].active.len() < 2 {
        return 0xffff_ffff;
    }
    battle.seconds = seconds;
    battle.clock = Some(battle_full_clock(handle, offense));
    let struck_offense = battle_struck_for_side(battle, offense) && offense != defense;
    let struck_defense = battle_struck_for_side(battle, defense);
    let _ = struck_offense;
    let layout0 = battle_kill_layout(battle, 0, false);
    let layout1 = battle_kill_layout(battle, 1, false);
    let layout0_struck = if struck_defense && defense == 0 {
        battle_kill_layout(battle, 0, true)
    } else {
        Vec::new()
    };
    let layout1_struck = if struck_defense && defense == 1 {
        battle_kill_layout(battle, 1, true)
    } else {
        Vec::new()
    };
    let use0 = if defense == 0 && struck_defense && !layout0_struck.is_empty() {
        layout0_struck.as_slice()
    } else {
        layout0.as_slice()
    };
    let use1 = if defense == 1 && struck_defense && !layout1_struck.is_empty() {
        layout1_struck.as_slice()
    } else {
        layout1.as_slice()
    };
    if use0.is_empty() || use1.is_empty() {
        battle.layouts[0] = Some(layout0);
        battle.layouts[2] = Some(layout1);
        if !layout0_struck.is_empty() {
            battle.layouts[1] = Some(layout0_struck);
        }
        if !layout1_struck.is_empty() {
            battle.layouts[3] = Some(layout1_struck);
        }
        return 0xffff_fffe;
    }
    let count0 = battle.teams[0].active.len();
    let count1 = battle.teams[1].active.len();
    let mut reader0 = Reader {
        data: use0,
        cursor: 0,
    };
    let team0 = Team::read(&mut reader0, count0, count1);
    let mut reader1 = Reader {
        data: use1,
        cursor: 0,
    };
    let team1 = Team::read(&mut reader1, count1, count0);
    let teams = [team0, team1];
    let mut dynamic = [0.0f64; 96];
    dynamic[POSSESSION_DYNAMIC_OFFENSE] = offense as f64;
    dynamic[POSSESSION_DYNAMIC_SECONDS_REMAINING] = seconds;
    dynamic[POSSESSION_DYNAMIC_PERIOD_INDEX] = (battle.period - 1) as f64;
    dynamic[POSSESSION_DYNAMIC_PERIOD_FOULS] = battle.period_fouls[0];
    dynamic[POSSESSION_DYNAMIC_PERIOD_FOULS + 1] = battle.period_fouls[1];
    dynamic[POSSESSION_DYNAMIC_POSSESSION_START_INDEX] = battle.possession_start as f64;
    dynamic[POSSESSION_DYNAMIC_SHOT_CLOCK] = battle.clock.map_or(-1.0, |clock| clock);
    dynamic[POSSESSION_DYNAMIC_RNG_STATE] = battle.rng_state as f64;
    for side in 0..2 {
        let forced = {
            let mut value = -1.0;
            for (position, apron_handle) in battle.aprons.iter().enumerate() {
                let target = battle.apron_targets.get(position).copied().unwrap_or(-1);
                if target < 0 {
                    continue;
                }
                let Some(apron) = apron_ref(*apron_handle as u32) else {
                    continue;
                };
                if apron.side != side as u32 || !apron.active {
                    continue;
                }
                if battle
                    .participants
                    .get(target as usize)
                    .is_some_and(|participant| participant.active && participant.team == side)
                    && apron_isolation(*apron_handle as u32) != 0
                {
                    if let Some(slot) = battle.teams[side]
                        .active
                        .iter()
                        .position(|index| *index as i32 == target)
                    {
                        value = slot as f64;
                    }
                }
            }
            value
        };
        dynamic[POSSESSION_DYNAMIC_FORCED_ACTOR + side] = forced;
        let mut chance = 0.0f64;
        for apron_handle in battle.aprons.iter() {
            chance = chance.max(apron_interception_chance(*apron_handle as u32, side as u32));
        }
        dynamic[POSSESSION_DYNAMIC_PASS_INTERCEPTION_CHANCE + side] = chance;
    }
    let mut cursor = POSSESSION_DYNAMIC_PERSONAL_FOULS_OFFSET;
    for side in 0..2 {
        for &index in &battle.teams[side].active {
            dynamic[cursor] = battle.participants[index].personal_fouls;
            cursor += 1;
        }
    }
    let evidence_base = POSSESSION_DYNAMIC_EVIDENCE_BASE_OFFSET + count0 + count1;
    let mut cursor = evidence_base;
    for side in 0..2 {
        for &index in &battle.teams[side].active {
            dynamic[cursor] =
                if battle_evidence_mask_for(&battle.participants, index) == ALL_CHANNELS {
                    2.0
                } else {
                    0.0
                };
            cursor += 1;
        }
    }
    let constants = battle.c;
    let mut trip = Trip {
        c: &constants,
        teams: &teams,
        dynamic: &dynamic,
        battle: handle,
        rng: Rng {
            state: battle.rng_state,
            internal: battle.internal_rng,
        },
        offense,
        remaining: seconds,
        started_remaining: seconds,
        period_index: (battle.period - 1) as usize,
        score_margin: 0.0,
        period_fouls: battle.period_fouls,
        personal: [[0.0; 10]; 2],
        possession_start: battle.possession_start,
        clock: battle.clock,
        dead: false,
        foul_index: 0,
        continuations: 0,
        rush_penalty: 0.0,
        handler: -1,
        shooter: -1,
        defender: -1,
        trip_rebounds: [0.0, 0.0],
        shooter_heat: [0.0; 20],
        stats: [[[0.0; STAT_FIELDS]; MAX_UNITS]; 2],
        evidence_base,
        done: false,
        ended: false,
        period_ended: false,
    };
    for side in 0..2 {
        for (slot, index) in battle.teams[side].active.iter().enumerate() {
            trip.personal[side][slot] = battle.participants[*index].personal_fouls;
        }
    }
    trip.sample_havoc();
    let ended = trip.ended;
    let remaining = trip.remaining;
    battle.seconds = remaining;
    battle.clock = trip.clock;
    battle.period_fouls = trip.period_fouls;
    battle.possession_start = trip.possession_start;
    battle.rng_state = trip.rng.state;
    for side in 0..2 {
        for (slot, index) in battle.teams[side].active.iter().enumerate() {
            battle.participants[*index].personal_fouls = trip.personal[side][slot];
        }
    }
    let elapsed = seconds - remaining;
    if elapsed > 0.0 {
        for side in 0..2 {
            for &index in &battle.teams[side].active {
                battle.participants[index].active_seconds += elapsed;
            }
        }
    }
    for side in 0..2 {
        let count = battle.teams[side].active.len();
        for unit in 0..=count {
            for field in 0..STAT_FIELDS {
                let value = trip.stats[side][unit][field];
                if value == 0.0 {
                    continue;
                }
                if unit == 0 {
                    battle.teams[side].stats[field] += value;
                } else if let Some(index) = battle.teams[side].active.get(unit - 1).copied() {
                    battle.participants[index].stats[field] += value;
                }
            }
        }
    }
    battle.layouts[0] = Some(layout0);
    battle.layouts[2] = Some(layout1);
    if !layout0_struck.is_empty() {
        battle.layouts[1] = Some(layout0_struck);
    }
    if !layout1_struck.is_empty() {
        battle.layouts[3] = Some(layout1_struck);
    }
    ended as u32
}

fn battle_round_court_seconds(battle: &Battle, game_seconds: f64) -> (Vec<f64>, f64) {
    let mut seconds = vec![0.0; battle.participants.len()];
    for (index, participant) in battle.participants.iter().enumerate() {
        if participant.started {
            seconds[index] = participant.active_seconds.round();
        }
    }
    for slot in 0..10 {
        let side = slot / 5;
        let slot = slot % 5;
        let chain: Vec<usize> = battle
            .participants
            .iter()
            .enumerate()
            .filter(|(_, participant)| {
                participant.team == side && participant.kind != PARTICIPANT_KIND_CLONE && participant.slot_index == slot
            })
            .map(|(index, _)| index)
            .collect();
        if chain.is_empty() {
            continue;
        }
        let rounded: f64 = chain.iter().map(|index| seconds[*index]).sum();
        let error = game_seconds - rounded;
        if error == 0.0 {
            continue;
        }
        let mut best = chain[0];
        let mut best_fraction = f64::NEG_INFINITY;
        for index in &chain {
            let fraction = battle.participants[*index].active_seconds
                - battle.participants[*index].active_seconds.floor();
            if fraction > best_fraction {
                best_fraction = fraction;
                best = *index;
            }
        }
        seconds[best] += error;
    }
    let clone_seconds: f64 = battle
        .participants
        .iter()
        .enumerate()
        .filter(|(_, participant)| participant.kind == PARTICIPANT_KIND_CLONE && participant.started)
        .map(|(index, _)| seconds[index])
        .sum();
    (seconds, clone_seconds)
}

fn battle_highlights(battle: &Battle) -> Vec<[f64; HIGHLIGHT_FIELDS]> {
    let mut highlights: Vec<[f64; HIGHLIGHT_FIELDS]> = Vec::new();
    for entry in &battle.scoring {
        if highlights.len() >= MAX_HIGHLIGHTS {
            break;
        }
        let addend_count = entry[BATTLE_SCORING_ADDEND_COUNT] as usize;
        let multiplier_count = entry[BATTLE_SCORING_MULTIPLIER_COUNT] as usize;
        if addend_count == 0 && multiplier_count == 0 {
            continue;
        }
        let source = if addend_count > 0 {
            entry[BATTLE_SCORING_ADDENDS] as usize
        } else {
            entry[BATTLE_SCORING_MULTIPLIERS] as usize
        };
        let mut record = [0.0; HIGHLIGHT_FIELDS];
        record[BATTLE_HIGHLIGHT_RECORD_KIND] = BATTLE_HIGHLIGHT_KIND_MUTATION as f64;
        record[BATTLE_HIGHLIGHT_RECORD_PERIOD] = entry[BATTLE_SCORING_PERIOD];
        record[BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS] = entry[BATTLE_SCORING_CLOCK_SECONDS];
        record[BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX] = entry[BATTLE_SCORING_ACTOR_INDEX];
        record[BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX] = mutation_of_source(source) as f64;
        record[BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA] = entry[BATTLE_SCORING_POINTS] - entry[BATTLE_SCORING_NOMINAL_POINTS];
        highlights.push(record);
    }
    for team_index in 0..2 {
        for index in battle.teams[team_index].participants.clone() {
            if highlights.len() >= MAX_HIGHLIGHTS {
                break;
            }
            let participant = &battle.participants[index];
            if highlights.len() >= MAX_HIGHLIGHTS {
                break;
            }
            let fouled_out = (participant.kind == PARTICIPANT_KIND_STARTER && participant.replaced)
                || (participant.kind == PARTICIPANT_KIND_CLONE && participant.clone_exited);
            if fouled_out {
                let mut record = [0.0; HIGHLIGHT_FIELDS];
                record[BATTLE_HIGHLIGHT_RECORD_KIND] = BATTLE_HIGHLIGHT_KIND_FOUL_OUT as f64;
                record[BATTLE_HIGHLIGHT_RECORD_PERIOD] = battle.period as f64;
                record[BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS] = 0.0;
                record[BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX] = index as f64;
                record[BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX] = -1.0;
                record[BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA] = 0.0;
                highlights.push(record);
            }
        }
    }
    let mut totals = [[0.0f64; 40]; 2];
    for entry in &battle.scoring {
        let side = entry[BATTLE_SCORING_SIDE] as usize;
        let period = entry[BATTLE_SCORING_PERIOD] as usize - 1;
        if side < 2 && period < 40 {
            totals[side][period] += entry[BATTLE_SCORING_POINTS];
        }
    }
    for side in 0..2 {
        if highlights.len() >= MAX_HIGHLIGHTS {
            break;
        }
        if let Some(position) = totals[side]
            .iter()
            .take(battle.period as usize)
            .position(|value| *value < 0.0)
        {
            let mut record = [0.0; HIGHLIGHT_FIELDS];
            record[BATTLE_HIGHLIGHT_RECORD_KIND] = BATTLE_HIGHLIGHT_KIND_NEGATIVE_SCORE as f64;
            record[BATTLE_HIGHLIGHT_RECORD_PERIOD] = position as f64 + 1.0;
            record[BATTLE_HIGHLIGHT_RECORD_CLOCK_SECONDS] = 0.0;
            record[BATTLE_HIGHLIGHT_RECORD_PARTICIPANT_INDEX] = -1.0;
            record[BATTLE_HIGHLIGHT_RECORD_MUTATION_INDEX] = -1.0;
            record[BATTLE_HIGHLIGHT_RECORD_POINTS_DELTA] = totals[side][position];
            highlights.push(record);
        }
    }
    highlights
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_finalize(handle: u32, game_seconds: f64) -> u32 {
    let Some(battle) = battle_ptr(handle) else {
        return 1;
    };
    battle_expire_extra(handle);
    let home = battle.side_points(0);
    let away = battle.side_points(1);
    let sequence = battle.push_event(EV_GAME_END);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD0, home);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD1, away);
    battle.set_event(sequence, BATTLE_EVENT_PAYLOAD2, if home > away { 0.0 } else { 1.0 });
    let (seconds, _clone_seconds) = battle_round_court_seconds(battle, game_seconds);
    let highlights = battle_highlights(battle);
    let rollups: Vec<[f64; ROLLUP_FIELDS]> = {
        let mut records = Vec::new();
        for side in 0..2 {
            for index in battle.teams[side].participants.clone() {
                let participant = &battle.participants[index];
                if participant.mutation_count == 0 {
                    continue;
                }
                let active_seconds = participant.active_seconds.round();
                for ordinal in 0..participant.mutation_count {
                    let mutation = participant.mutation_order[ordinal];
                    if mutation == 0 {
                        continue;
                    }
                    let mutation = mutation - 1;
                    if mutation >= MUTATION_COUNT {
                        continue;
                    }
                    let counters = participant.rollup[mutation];
                    let mut record = [0.0; ROLLUP_FIELDS];
                    record[BATTLE_ROLLUP_RECORD_OWNER_INDEX] = index as f64;
                    record[BATTLE_ROLLUP_RECORD_MUTATION_INDEX] = mutation as f64;
                    record[BATTLE_ROLLUP_RECORD_SIDE] = side as f64;
                    for field in 0..ROLLUP_COUNTER_FIELDS {
                        record[BATTLE_ROLLUP_RECORD_COUNTERS + field] = counters[field];
                    }
                    record[BATTLE_ROLLUP_RECORD_SWAP_SECONDS] =
                        if mutation == MUT_BODY_SNATCHER || mutation == MUT_FUSION_DANCE {
                            active_seconds
                        } else {
                            0.0
                        };
                    record[BATTLE_ROLLUP_RECORD_CAP_SECONDS] =
                        if mutation == MUT_THE_GREAT_EQUALIZER {
                            active_seconds
                        } else {
                            0.0
                        };
                    record[BATTLE_ROLLUP_RECORD_ACTIVE_SECONDS] = active_seconds;
                    records.push(record);
                    if records.len() >= MAX_ROLLUPS {
                        break;
                    }
                }
                if records.len() >= MAX_ROLLUPS {
                    break;
                }
            }
            if records.len() >= MAX_ROLLUPS {
                break;
            }
        }
        records
    };
    let scratch = battle_scratch();
    let mut cursor;
    scratch[BATTLE_OUTPUT_TEAM_COUNT] = 2.0;
    scratch[BATTLE_OUTPUT_PARTICIPANT_COUNT] = battle.participants.len() as f64;
    scratch[BATTLE_OUTPUT_ROLLUP_COUNT] = rollups.len() as f64;
    scratch[BATTLE_OUTPUT_HIGHLIGHT_COUNT] = highlights.len() as f64;
    scratch[BATTLE_OUTPUT_EVENT_COUNT] = battle.events.len() as f64;
    scratch[BATTLE_OUTPUT_SCORING_COUNT] = battle.scoring.len() as f64;
    scratch[BATTLE_OUTPUT_PERIOD] = battle.period as f64;
    scratch[BATTLE_OUTPUT_TEAM_RECORD_FIELDS] = TEAM_RECORD_FIELDS as f64;
    scratch[BATTLE_OUTPUT_PARTICIPANT_RECORD_FIELDS] = PARTICIPANT_RECORD_FIELDS as f64;
    scratch[BATTLE_OUTPUT_ROLLUP_FIELDS] = ROLLUP_FIELDS as f64;
    scratch[BATTLE_OUTPUT_HIGHLIGHT_FIELDS] = HIGHLIGHT_FIELDS as f64;
    cursor = BATTLE_OUTPUT_HEADER_DOUBLES;
    for side in 0..2 {
        let base = cursor;
        let stats = battle.teams[side].stats;
        scratch[base + BATTLE_TEAM_RECORD_SIDE] = side as f64;
        scratch[base + BATTLE_TEAM_RECORD_POINTS] = battle.side_points(side);
        for field in 0..STAT_FIELDS {
            scratch[base + BATTLE_TEAM_RECORD_STATS + field] = stats[field];
        }
        scratch[base + BATTLE_TEAM_RECORD_TEAM_BONUS_POINTS] = battle.team_bonus_points(side);
        scratch[base + BATTLE_TEAM_RECORD_COURT_SECONDS] = 5.0 * game_seconds
            + battle
                .participants
                .iter()
                .enumerate()
                .filter(|(_, p)| p.team == side && p.kind == PARTICIPANT_KIND_CLONE && p.started)
                .map(|(i, _)| seconds[i])
                .sum::<f64>();
        cursor += TEAM_RECORD_FIELDS;
    }
    for index in 0..battle.participants.len() {
        let participant = &battle.participants[index];
        let base = cursor;
        scratch[base + BATTLE_PARTICIPANT_RECORD_PARTICIPANT_INDEX] = index as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_KIND] = participant.kind as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_SLOT_INDEX] = participant.slot_index as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_OWNER_INDEX] = participant.owner as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_ACTIVE_SECONDS] = seconds[index];
        scratch[base + BATTLE_PARTICIPANT_RECORD_CHARGED_FOULS] =
            participant.charged_fouls as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_STARTED] = participant.started as u32 as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_REPLACED] = participant.replaced as u32 as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_CLONE_EXITED] =
            participant.clone_exited as u32 as f64;
        scratch[base + BATTLE_PARTICIPANT_RECORD_POINTS] = battle.participant_points(index);
        for field in 0..STAT_FIELDS {
            scratch[base + BATTLE_PARTICIPANT_RECORD_STATS + field] = participant.stats[field];
        }
        cursor += PARTICIPANT_RECORD_FIELDS;
    }
    for record in &rollups {
        for field in 0..ROLLUP_FIELDS {
            scratch[cursor + field] = record[field];
        }
        cursor += ROLLUP_FIELDS;
    }
    for record in &highlights {
        for field in 0..HIGHLIGHT_FIELDS {
            scratch[cursor + field] = record[field];
        }
        cursor += HIGHLIGHT_FIELDS;
    }
    for side in 0..2 {
        scratch[cursor] = side as f64;
        cursor += 1;
        scratch[cursor] = battle.period as f64;
        cursor += 1;
        for period in 0..battle.period as usize {
            scratch[cursor] = battle
                .scoring
                .iter()
                .filter(|entry| entry[BATTLE_SCORING_SIDE] as usize == side && entry[BATTLE_SCORING_PERIOD] as usize == period + 1)
                .map(|entry| entry[BATTLE_SCORING_POINTS])
                .fold(0.0, |total, points| total + points);
            cursor += 1;
        }
    }
    0
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_output_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(BATTLE_SCRATCH).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_event_ptr(handle: u32) -> *const f64 {
    battle_ref(handle).map_or(core::ptr::null(), |battle| battle.events.as_ptr().cast())
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_event_count(handle: u32) -> u32 {
    battle_ref(handle).map_or(0, |battle| battle.events.len() as u32)
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_scoring_ptr(handle: u32) -> *const f64 {
    battle_ref(handle).map_or(core::ptr::null(), |battle| battle.scoring.as_ptr().cast())
}
#[unsafe(no_mangle)]
pub extern "C" fn battle_scoring_count(handle: u32) -> u32 {
    battle_ref(handle).map_or(0, |battle| battle.scoring.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_layout_ptr(handle: u32, side: u32, struck: u32) -> *const f64 {
    battle_ref(handle)
        .and_then(|b| b.layouts.get(side as usize * 2 + struck as usize))
        .and_then(|v| v.as_ref())
        .map_or(core::ptr::null(), |v| v.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn battle_run_segment(
    handle: u32,
    mut offense: u32,
    mut seconds: f64,
    first: u32,
    mut possession_id: u32,
    resume: u32,
) -> u32 {
    let mut first = first != 0;
    let mut pending_resume = resume != 0;
    while seconds > 0.0 {
        if !pending_resume {
            if battle_consume_extra(handle, offense) < 0 && !first {
                offense = 1 - offense;
            }
            first = false;
            possession_id += 1;
            battle_begin_possession(handle, possession_id, offense);
            let defense = (1 - offense) as u32;
            if battle_required_layout(handle, defense) != 0
                && battle_struck_layout_missing(handle, defense as usize)
            {
                let output = battle_scratch();
                output[0] = offense as f64;
                output[1] = seconds;
                output[2] = possession_id as f64;
                return 4;
            }
        }
        pending_resume = false;
        let ended = battle_trip(handle, offense, seconds);
        if ended >= 0xffff_fffe {
            return ended;
        }
        seconds = battle_seconds(handle);
        battle_end_possession(handle, offense);
        let changed = battle_boundary(handle);
        if changed != 0 || ended == 0 || seconds <= 0.0 {
            let output = battle_scratch();
            output[0] = offense as f64;
            output[1] = seconds;
            output[2] = possession_id as f64;
            return changed | if ended == 0 || seconds <= 0.0 { 2 } else { 0 };
        }
    }
    2
}

fn battle_struck_layout_missing(handle: u32, side: usize) -> bool {
    battle_ref(handle).is_none_or(|battle| {
        battle
            .layouts
            .get(side * 2 + 1)
            .is_none_or(|layout| layout.is_none() || layout.as_ref().is_none_or(|value| value.is_empty()))
    })
}
