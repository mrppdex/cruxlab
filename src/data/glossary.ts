export type GlossaryCategory =
  | 'load_recovery'
  | 'finger_strength'
  | 'safety_physiology'
  | 'grades_comp'
  | 'planning'
  | 'coach_crosslab';

export const GLOSSARY_CATEGORIES: { id: GlossaryCategory; label: string }[] = [
  { id: 'load_recovery', label: 'Load & Recovery' },
  { id: 'finger_strength', label: 'Finger & Strength' },
  { id: 'safety_physiology', label: 'Safety & Physiology' },
  { id: 'grades_comp', label: 'Grades & Competition' },
  { id: 'planning', label: 'Periodization & Planning' },
  { id: 'coach_crosslab', label: 'AI Coach & Cross-Lab' },
];

export type GlossaryTermId =
  | 'acwr'
  | 'ewma'
  | 'acute_chronic'
  | 'srpe'
  | 'rpe'
  | 'au'
  | 'fli'
  | 'banister'
  | 'ctl'
  | 'atl'
  | 'perf_index'
  | 'tau_decay'
  | 'monotony_strain'
  | 'readiness_score'
  | 'cns'
  | 'critical_force'
  | 'w_prime'
  | 'giles_7_3'
  | 'multi_trial_ols'
  | 'r_squared'
  | 'tte'
  | 'rfd'
  | 'mvc'
  | 'max_hang'
  | 'bw'
  | 'tut'
  | 'z_score'
  | 'grips'
  | 'phv'
  | 'maturity_offset'
  | 'epiphyseal_risk'
  | 'pip_joint'
  | 'reds'
  | 'ioc'
  | 'ffm'
  | 'cho'
  | 'a2_pulley'
  | 'a4_pulley'
  | 'antagonist'
  | 'ape_index'
  | 'ircra'
  | 'grade_scales'
  | 'font_v_french'
  | 'yds'
  | 'flash_onsight_rp'
  | 'ifsc'
  | 'ifsc_boulder'
  | 'ifsc_lead'
  | 'crux'
  | 'periodization'
  | 'periodization_models'
  | 'macrocycle'
  | 'microcycle'
  | 'deload'
  | 'taper'
  | 'auto_regulation'
  | 'roi_limiter'
  | 'six_pillars'
  | 'arc_climbing'
  | 'four_by_four'
  | 'byok'
  | 'cross_lab_sync'
  | 'peer_notes'
  | 'doi';

export interface GlossaryEntry {
  id: GlossaryTermId;
  term: string;
  abbreviation?: string;
  category: GlossaryCategory;
  standsFor: string;
  teenMeaning: string;
  howToRead: string;
  aliases?: string[];
}

export const GLOSSARY_TERMS: Record<GlossaryTermId, GlossaryEntry> = {
  acwr: {
    id: 'acwr',
    term: 'ACWR (EWMA)',
    abbreviation: 'ACWR',
    category: 'load_recovery',
    standsFor: 'Acute-to-Chronic Workload Ratio (Exponentially Weighted)',
    teenMeaning:
      'Compares how hard you trained this past week to what your body is used to over the last month. Newer sessions count a bit more than older ones so sudden spikes show up right away.',
    howToRead:
      '0.8–1.3 = Sweet spot (building fitness safely). 1.3–1.5 = Caution (watch for finger soreness). >1.5 = Spike risk (back off volume or intensity). <0.8 = Underloading / recovering.',
    aliases: ['workload ratio', 'williams 2017', 'spike risk'],
  },
  ewma: {
    id: 'ewma',
    term: 'EWMA',
    abbreviation: 'EWMA',
    category: 'load_recovery',
    standsFor: 'Exponentially Weighted Moving Average',
    teenMeaning:
      'A smart rolling average that gives more weight to your most recent workouts and gradually fades out older ones. It catches sudden training jumps much better than a simple average.',
    howToRead:
      'CruxLab uses a 7-day EWMA for Acute load and a 28-day EWMA for Chronic load to calculate your ACWR every day.',
    aliases: ['moving average', 'rolling average'],
  },
  acute_chronic: {
    id: 'acute_chronic',
    term: 'Acute / Chronic Load',
    abbreviation: 'Acute / Chronic',
    category: 'load_recovery',
    standsFor: '7-Day Recent Load vs. 28-Day Rolling Baseline',
    teenMeaning:
      'Acute load is your short-term training stress from the last 7 days (like how tired your body feels right now). Chronic load is your 28-day fitness base (what your tendons and muscles are adapted to handle).',
    howToRead:
      'You want Acute and Chronic to rise slowly together. If Acute jumps way above Chronic (more than 1.3×), your fingers and joints are taking more stress than they are ready for.',
    aliases: ['7d load', '28d load', 'baseline'],
  },
  srpe: {
    id: 'srpe',
    term: 'sRPE',
    abbreviation: 'sRPE',
    category: 'load_recovery',
    standsFor: 'Session Rating of Perceived Exertion',
    teenMeaning:
      'Your total workout score for a session. It multiplies how long you trained (in minutes) by how hard it felt (1 to 10).',
    howToRead:
      'A 60-min easy technique session at RPE 4 = 240 AU. A 90-min hard limit session at RPE 8 = 720 AU. Typical weekly totals for competitive climbers sit around 1,500–2,800 AU.',
    aliases: ['session rpe', 'workload', 'foster'],
  },
  rpe: {
    id: 'rpe',
    term: 'RPE',
    abbreviation: 'RPE',
    category: 'load_recovery',
    standsFor: 'Rating of Perceived Exertion (1–10 Scale)',
    teenMeaning:
      'A simple 1-to-10 score for how hard a session felt overall, including both your muscles and your brain.',
    howToRead:
      '1–3 = Easy / recovery. 4–6 = Moderate / technical flow. 7–8 = Hard / productive training. 9–10 = All-out limit or comp round.',
    aliases: ['effort', 'intensity', 'perceived exertion'],
  },
  au: {
    id: 'au',
    term: 'AU',
    abbreviation: 'AU',
    category: 'load_recovery',
    standsFor: 'Arbitrary Units',
    teenMeaning:
      'The point unit used to measure training load (like sRPE and Strain). It has no physical unit like kilograms or meters—it is just a consistent score so you can compare one week to another.',
    howToRead:
      'Calculated as Minutes × RPE. For example, 60 min × RPE 7 = 420 AU. Track the trend over weeks rather than stressing over a single day.',
    aliases: ['load units', 'points'],
  },
  fli: {
    id: 'fli',
    term: 'Finger Load Index (FLI)',
    abbreviation: 'FLI',
    category: 'load_recovery',
    standsFor: 'Climbing-Specific Finger Tendon Stress Score',
    teenMeaning:
      'Tracks how much stress went specifically into your finger pulleys and flexors, not just your whole body. Small edges and full crimps multiply the score way more than jugs or open-hand climbing.',
    howToRead:
      'Watch Finger ACWR separately from Total ACWR. You can feel totally fine cardio-wise while your Finger Load spikes if you spend a whole week on tiny crimps.',
    aliases: ['finger load', 'tendon load'],
  },
  banister: {
    id: 'banister',
    term: 'Banister Readiness',
    abbreviation: 'Banister',
    category: 'load_recovery',
    standsFor: 'Banister Impulse-Response Fitness–Fatigue Model',
    teenMeaning:
      'A math model that treats every workout as two competing waves: a slow-building Fitness wave and a fast-rising (but fast-fading) Fatigue wave. Your performance is Fitness minus Fatigue.',
    howToRead:
      'During heavy training blocks, Fatigue hides your Fitness. When you taper before a comp, Fatigue drops fast while Fitness stays high—making your Performance curve peak on comp day.',
    aliases: ['fitness fatigue model', 'impulse response'],
  },
  ctl: {
    id: 'ctl',
    term: 'Fitness (CTL)',
    abbreviation: 'CTL',
    category: 'load_recovery',
    standsFor: 'Chronic Training Load (42-Day Slow Fitness Wave)',
    teenMeaning:
      'Your long-term climbing engine built over roughly 6 weeks of consistent sessions. It takes weeks to build, which is why it also sticks around when you take a short rest.',
    howToRead:
      'Higher CTL means a bigger fitness base. Aim for steady upward steps week to week rather than big jumps.',
    aliases: ['fitness', 'chronic training load'],
  },
  atl: {
    id: 'atl',
    term: 'Fatigue (ATL)',
    abbreviation: 'ATL',
    category: 'load_recovery',
    standsFor: 'Acute Training Load (12-Day Fast Fatigue Wave)',
    teenMeaning:
      'How beat up your body and nervous system are from the last week or two of hard climbing. It spikes quickly after tough sessions and clears out quickly when you rest.',
    howToRead:
      'If Fatigue stays higher than Fitness for weeks, you will feel flat and heavy on the wall. A 4–7 day deload or 10–14 day taper drops ATL fast.',
    aliases: ['fatigue', 'acute training load'],
  },
  perf_index: {
    id: 'perf_index',
    term: 'Perf Index',
    abbreviation: 'Perf Index',
    category: 'load_recovery',
    standsFor: 'Projected Performance Index (Fitness − Fatigue)',
    teenMeaning:
      'Your estimated "send readiness" on any given day, calculated by subtracting short-term Fatigue from long-term Fitness.',
    howToRead:
      'Negative or flat numbers during a hard training block are totally normal. You want Perf Index climbing into positive territory right on your target comp or project date.',
    aliases: ['performance index', 'form', 'tsb', 'freshness'],
  },
  tau_decay: {
    id: 'tau_decay',
    term: 'Tau Decay (τ₁ / τ₂)',
    abbreviation: 'τ₁ / τ₂',
    category: 'load_recovery',
    standsFor: 'Time Constants for Fitness (42d) & Fatigue (12d) Decay',
    teenMeaning:
      'Controls how fast Fitness and Fatigue fade when you stop training. Because Fatigue fades ~3.5× faster (12 days) than Fitness (42 days), resting for 10–14 days reveals your peak shape.',
    howToRead:
      'τ₁ = 42 days (Fitness stays around). τ₂ = 12 days (Fatigue clears fast). That gap is the whole secret behind why tapering works.',
    aliases: ['tau', 'decay', 'time constant'],
  },
  monotony_strain: {
    id: 'monotony_strain',
    term: 'Monotony & Strain',
    abbreviation: 'Monotony / Strain',
    category: 'load_recovery',
    standsFor: 'Foster’s Daily Load Variability & Cumulative Weekly Stress',
    teenMeaning:
      'Monotony measures whether every day of your week feels the exact same hardness. Strain multiplies your weekly load by Monotony—doing medium-hard every single day with no easy days drives Strain sky-high.',
    howToRead:
      'Keep Monotony < 2.0 by mixing hard days with genuinely easy/recovery days. High Strain (>4,000–6,000 AU) predicts illness and burnout.',
    aliases: ['foster monotony', 'weekly strain'],
  },
  readiness_score: {
    id: 'readiness_score',
    term: 'Readiness Score (0–100)',
    abbreviation: 'Readiness',
    category: 'load_recovery',
    standsFor: 'Composite Daily Check-In (Sleep, Finger Freshness, Skin, Drive, Soreness)',
    teenMeaning:
      'A quick morning 1–5 check-in converted into a 0–100 score. Finger stiffness counts extra heavily because tendons recover slower than muscles.',
    howToRead:
      '70–100 = Green (full session). 45–69 = Amber (trim volume & cap intensity). <45 = Red (recovery/mobility only).',
    aliases: ['morning check-in', 'green amber red', 'wellness'],
  },
  cns: {
    id: 'cns',
    term: 'CNS Fatigue',
    abbreviation: 'CNS',
    category: 'load_recovery',
    standsFor: 'Central Nervous System',
    teenMeaning:
      'Your brain and spinal cord—the electrical system that tells your muscles to fire fast and hard. Heavy limit bouldering, max lifting, or long intense runs drain CNS energy even if your fingers feel fine.',
    howToRead:
      'When CNS fatigue is high, explosive moves feel sluggish and coordination drops. Take full rest between hard attempts (3–5 min) and sleep well to recharge it.',
    aliases: ['nervous system', 'systemic fatigue'],
  },
  critical_force: {
    id: 'critical_force',
    term: 'Critical Force (CF)',
    abbreviation: 'CF',
    category: 'finger_strength',
    standsFor: 'Aerobic Finger Endurance Threshold',
    teenMeaning:
      'The heaviest force your fingers can hold and release over and over without getting pumped out. Think of it as your forearm aerobic ceiling—crucial for long lead routes and back-to-back boulder attempts.',
    howToRead:
      'Measured in kg and % of body weight (% BW). Most strong climbers sit around 40–55% BW on a 20mm edge; higher CF means slower pump on routes.',
    aliases: ['aerobic threshold', 'forearm endurance'],
  },
  w_prime: {
    id: 'w_prime',
    term: "W' (W-Prime)",
    abbreviation: "W'",
    category: 'finger_strength',
    standsFor: 'Anaerobic Finger Work Capacity Above Critical Force',
    teenMeaning:
      "Your forearm \"turbo battery\" above Critical Force. Every time you pull harder than your CF on a crux sequence, you drain W'; when you shake out on a jug below CF, you slowly recharge it.",
    howToRead:
      "Measured in kg·s (impulse). A bigger W' lets you survive longer hard crux sequences (like 8–12 intense moves in a row) before your forearms blow up.",
    aliases: ['w prime', 'anaerobic capacity', 'impulse', 'turbo battery'],
  },
  giles_7_3: {
    id: 'giles_7_3',
    term: 'Giles 7s:3s Protocol',
    abbreviation: '7s:3s',
    category: 'finger_strength',
    standsFor: '24-Rep All-Out Intermittent Hangboard Test (7s Hang / 3s Rest)',
    teenMeaning:
      'A 4-minute finger endurance test where you pull as hard as you can for 7 seconds, rest 3 seconds, and repeat 24 times. Your force drops at first and then flattens out at your Critical Force.',
    howToRead:
      "The flat plateau at the end (last 6 reps) equals your Critical Force, and the extra force you pulled above that line adds up to your W' battery.",
    aliases: ['all-out test', 'giles 2021', 'repeaters'],
  },
  multi_trial_ols: {
    id: 'multi_trial_ols',
    term: 'Multi-Trial OLS',
    abbreviation: 'OLS',
    category: 'finger_strength',
    standsFor: 'Ordinary Least Squares Regression Across 3–4 Exhaustive Hangs',
    teenMeaning:
      'An alternative way to find Critical Force and W\': you do 3 or 4 separate hangs to failure at different weights and fit a straight line to Force vs. 1/Time.',
    howToRead:
      'Where the line crosses the vertical axis = Critical Force (kg). The slope of the line = W\' (kg·s). Check R² to see how clean your test data was.',
    aliases: ['regression', 'linear fit', 'ordinary least squares'],
  },
  r_squared: {
    id: 'r_squared',
    term: 'R² (Fit Quality)',
    abbreviation: 'R²',
    category: 'finger_strength',
    standsFor: 'Coefficient of Determination (0.00 to 1.00)',
    teenMeaning:
      'Tells you how cleanly your test points line up with the math curve. Closer to 1.00 means super consistent pacing and reliable numbers.',
    howToRead:
      'R² ≥ 0.90 = Great, trustworthy test. 0.80–0.89 = Decent, usable. <0.80 = Noisy data (maybe one trial was cut short by skin or grip slip—consider retesting).',
    aliases: ['r2', 'r squared', 'goodness of fit'],
  },
  tte: {
    id: 'tte',
    term: 'Time to Exhaustion (TTE)',
    abbreviation: 'TTE',
    category: 'finger_strength',
    standsFor: 'Predicted Seconds Until Forearm Failure at a Given Force',
    teenMeaning:
      'Estimates how many seconds you can hang onto a hold at a specific % of your body weight before your W\' battery hits zero.',
    howToRead:
      'At forces below your Critical Force, TTE is very long (aerobic). Above CF, TTE shrinks fast—e.g. pulling 15 kg above CF with a 1,500 kg·s W\' gives ~100s total work.',
    aliases: ['time to failure', 'hang duration'],
  },
  rfd: {
    id: 'rfd',
    term: 'RFD (200ms)',
    abbreviation: 'RFD',
    category: 'finger_strength',
    standsFor: 'Rate of Force Development in the First 0.2 Seconds',
    teenMeaning:
      'How fast your fingers can snap onto a hold and reach high force—like latching a deadpoint or dynamic boulder move before your feet cut.',
    howToRead:
      'Measured in kg/s (or % BW/s). High max hang strength doesn’t automatically mean fast RFD; explosive finger pulls and campus/board moves train this.',
    aliases: ['rate of force development', 'contact strength', 'explosive power'],
  },
  mvc: {
    id: 'mvc',
    term: 'MVC (% MVC)',
    abbreviation: 'MVC',
    category: 'finger_strength',
    standsFor: 'Maximal Voluntary Contraction',
    teenMeaning:
      '100% of the peak finger force you can produce on a given edge right now. Training percentages (like 80% MVC) scale workouts to your exact strength.',
    howToRead:
      '85–95% MVC = Max strength hangs. 60–75% MVC = Endurance / repeaters. ≤80% MVC = Safe cap on Amber readiness days or during growth spurts.',
    aliases: ['max force', 'percent mvc', '1rm'],
  },
  max_hang: {
    id: 'max_hang',
    term: '7s Max Hang (% BW)',
    abbreviation: 'Max Hang',
    category: 'finger_strength',
    standsFor: 'Peak 7-Second Hang Force Relative to Body Weight',
    teenMeaning:
      'The heaviest total load (your body weight + added weight, or minus pulley assistance) you can hold for 7 seconds on a 20mm edge in a half-crimp.',
    howToRead:
      'Divided by your body weight as % BW: ~110–125% BW is solid V6–V8 / 7a–7b+ territory; 135–160%+ BW aligns with V10–V13 / 8a–8b+ benchmarks.',
    aliases: ['hangboard', '20mm edge', 'finger strength'],
  },
  bw: {
    id: 'bw',
    term: '% BW (Body Weight)',
    abbreviation: '% BW',
    category: 'finger_strength',
    standsFor: 'Percentage of Body Weight',
    teenMeaning:
      'Measures strength relative to how much you weigh so climbers of different sizes can compare fairly. 100% BW means hanging with your own body weight; 130% BW means body weight plus 30% extra load.',
    howToRead:
      'Example: if you weigh 60 kg and hang with +18 kg added (78 kg total), your max hang is 78 ÷ 60 = 130% BW.',
    aliases: ['body weight', 'relative strength', 'bw'],
  },
  tut: {
    id: 'tut',
    term: 'TUT',
    abbreviation: 'TUT',
    category: 'finger_strength',
    standsFor: 'Time Under Tension',
    teenMeaning:
      'The total number of seconds your fingers or muscles are actively pulling during a set or workout, not counting rest time.',
    howToRead:
      'Max-strength hang sets use short TUT (7–10s per set). Endurance repeaters use longer TUT (40–60s+ per set).',
    aliases: ['time under tension', 'hang time'],
  },
  z_score: {
    id: 'z_score',
    term: 'Z-Score & Percentile',
    abbreviation: 'Z-Score',
    category: 'finger_strength',
    standsFor: 'Standard Deviations Above or Below Target-Grade Norm',
    teenMeaning:
      'Shows how far above or below average you are compared to climbers at your target grade. 0.0 means right on the average (50th percentile).',
    howToRead:
      '+1.0 or higher = Clear strength (top ~16%). Between −0.5 and +0.5 = On par for your goal. Below −0.5 = Limiter worth targeting.',
    aliases: ['percentile', 'norm', 'radar score', 'standard deviation'],
  },
  grips: {
    id: 'grips',
    term: 'Grip Types',
    abbreviation: 'Grips',
    category: 'finger_strength',
    standsFor: 'Half Crimp, Open Hand, Full Crimp, Pinch & Sloper',
    teenMeaning:
      'Different ways your fingers grab holds. Half-crimp (90° middle joints, thumb off) and open-hand drag are safer for tendons; full-crimp (thumb-locked over index) puts much higher stress on the A2 pulley.',
    howToRead:
      'In training, use half-crimp or open-hand for hangboarding and save full-crimp for rare, well-rested outdoor or comp sends.',
    aliases: ['half crimp', 'open hand', 'full crimp', 'pinch', 'sloper'],
  },
  phv: {
    id: 'phv',
    term: 'PHV',
    abbreviation: 'PHV',
    category: 'safety_physiology',
    standsFor: 'Peak Height Velocity (Teen Growth Spurt Peak)',
    teenMeaning:
      'The fastest phase of a teen height growth spurt. Bones lengthen faster than tendons and growth plates harden, so finger joints need extra protection right around this window.',
    howToRead:
      'Pre-PHV = before growth spurt (< −1.0y). Circa-PHV = right in the growth spurt (−1.0y to +1.0y, highest growth-plate sensitivity). Post-PHV = growth plates closing (> +1.0y). Adults (19+) have closed growth plates.',
    aliases: ['peak height velocity', 'growth spurt', 'circa-phv', 'pre-phv', 'post-phv'],
  },
  maturity_offset: {
    id: 'maturity_offset',
    term: 'Maturity Offset',
    abbreviation: 'Maturity Offset',
    category: 'safety_physiology',
    standsFor: 'Estimated Years Before (−) or After (+) Peak Height Velocity',
    teenMeaning:
      'Shows where a youth climber is relative to their peak growth spurt using age, height, and (optionally) sitting height. Negative means before peak growth; positive means after.',
    howToRead:
      'Between −1.0y and +1.0y is the Circa-PHV caution zone where heavy full-crimp hangs and weighted double-dynos are automatically blocked.',
    aliases: ['moore 2015', 'mirwald 2002', 'sitting height'],
  },
  epiphyseal_risk: {
    id: 'epiphyseal_risk',
    term: 'Growth-Plate (Epiphyseal) Risk',
    abbreviation: 'Epiphyseal',
    category: 'safety_physiology',
    standsFor: 'Finger Joint Growth-Plate Stress & Fracture Risk Level',
    teenMeaning:
      'In youth climbers, the growth plates at the base of the middle finger bones are softer than adult bone. Too much full-crimping or sudden load spikes can irritate or fracture them.',
    howToRead:
      'Low = standard smart progression. Moderate = cap full-crimp volume & keep ≥48h between heavy finger days. High = strict ban on weighted full crimps & double-dyno campus.',
    aliases: ['growth plate', 'schoffl', 'finger fracture'],
  },
  pip_joint: {
    id: 'pip_joint',
    term: 'PIP Joint',
    abbreviation: 'PIP',
    category: 'safety_physiology',
    standsFor: 'Proximal Interphalangeal Joint (Middle Finger Knuckle)',
    teenMeaning:
      'The middle hinge joint of each finger—the one that bends sharply to ~90° when you crimp. In teens, its growth plate is the most common site of climbing overuse injury; in adults, synovitis (joint swelling) can happen if you over-crimp.',
    howToRead:
      'Morning stiffness or swelling around the middle knuckle is an early warning sign to switch to open-hand grips and drop volume.',
    aliases: ['middle joint', 'knuckle', 'synovitis'],
  },
  reds: {
    id: 'reds',
    term: 'REDs (IOC 2023)',
    abbreviation: 'REDs',
    category: 'safety_physiology',
    standsFor: 'Relative Energy Deficiency in Sport',
    teenMeaning:
      'Happens when a climber trains hard without eating enough fuel to cover both workouts and normal health, hormones, and bone strength. It tanks recovery, mood, and injury resilience.',
    howToRead:
      'CruxLab enforces the IOC 2023 REDs guardrail: it NEVER recommends weight loss or calorie cutting, and prioritizes fueling, sleep, and sustainable load.',
    aliases: ['red-s', 'energy availability', 'mountjoy 2023', 'fueling'],
  },
  ioc: {
    id: 'ioc',
    term: 'IOC (2023 Consensus)',
    abbreviation: 'IOC',
    category: 'safety_physiology',
    standsFor: 'International Olympic Committee',
    teenMeaning:
      'The global sports medicine authority that published the 2023 REDs Consensus Statement protecting athlete health, fueling, and bone density.',
    howToRead:
      'Wherever you see "IOC 2023" in CruxLab, it means the app is enforcing evidence-based fueling and anti-weight-cutting safeguards.',
    aliases: ['olympic committee', 'consensus'],
  },
  ffm: {
    id: 'ffm',
    term: 'FFM',
    abbreviation: 'FFM',
    category: 'safety_physiology',
    standsFor: 'Fat-Free Mass',
    teenMeaning:
      'Everything in your body other than stored fat—mostly muscle, bone, organs, and water. Sports nutritionists use FFM to calculate how many calories your body needs to stay healthy.',
    howToRead:
      'The IOC 2023 target for healthy energy availability is ≥45 kcal per kg of FFM per day after subtracting exercise calories.',
    aliases: ['fat free mass', 'lean mass', 'kcal/kg'],
  },
  cho: {
    id: 'cho',
    term: 'CHO',
    abbreviation: 'CHO',
    category: 'safety_physiology',
    standsFor: 'Carbohydrates',
    teenMeaning:
      'Your muscles’ and brain’s fastest fuel source (rice, oats, fruit, pasta, bread). Eating enough carbs before and after hard sessions keeps your power high and protects recovery.',
    howToRead:
      'On comp or heavy training days, aim for roughly 3–5+ g of CHO per kg of body weight across the day, plus quick carbs between rounds.',
    aliases: ['carbs', 'carbohydrates', 'fueling', 'glycogen'],
  },
  a2_pulley: {
    id: 'a2_pulley',
    term: 'A2 Pulley',
    abbreviation: 'A2',
    category: 'safety_physiology',
    standsFor: 'Main Tendon Sheath at the Base of Each Finger',
    teenMeaning:
      'The tough fibrous ring holding your flexor tendon tight against the bone near your palm. It’s the #1 most commonly tweaked finger structure in climbers.',
    howToRead:
      'Sharp pain or tenderness at the palm-side base of a finger is a red flag—stop crimping, switch to open-hand/recovery, and rest.',
    aliases: ['pulley', 'finger injury', 'tendon sheath'],
  },
  a4_pulley: {
    id: 'a4_pulley',
    term: 'A4 Pulley',
    abbreviation: 'A4',
    category: 'safety_physiology',
    standsFor: 'Middle-Phalanx Flexor Tendon Sheath',
    teenMeaning:
      'The second key tendon ring located between your middle knuckle and fingertip. Like the A2 pulley, it takes heavy force during aggressive crimping on tiny edges.',
    howToRead:
      'Tenderness on the palm side of the middle finger segment means back off small edges and allow 48–72h tendon recovery.',
    aliases: ['pulley', 'finger tendon'],
  },
  antagonist: {
    id: 'antagonist',
    term: 'Antagonist & Prehab',
    abbreviation: 'Prehab',
    category: 'safety_physiology',
    standsFor: 'Opposing Muscles (Push, Finger Extensors, Scapular Stabilizers)',
    teenMeaning:
      'Climbing works your pulling muscles super hard. Training the opposite muscles (push-ups, wrist/finger extensions, rotator cuff work) keeps shoulders, elbows, and fingers balanced.',
    howToRead:
      'Do 10–15 minutes of antagonist and mobility work 2× per week to prevent elbow tendinitis and shoulder impingement.',
    aliases: ['opposing muscles', 'extensors', 'shoulder health'],
  },
  ape_index: {
    id: 'ape_index',
    term: 'Ape Index',
    abbreviation: 'Ape Index',
    category: 'safety_physiology',
    standsFor: 'Arm Span Minus Standing Height (in cm)',
    teenMeaning:
      'Measures how long your arms are compared to your height. Positive (+3 cm) means your fingertips reach wider than you are tall; negative (−2 cm) means shorter.',
    howToRead:
      'Neither positive nor negative is "better"—positive helps on big reaches, while neutral/negative often gives better leverage on tight compression moves.',
    aliases: ['arm span', 'wingspan', 'reach'],
  },
  ircra: {
    id: 'ircra',
    term: 'IRCRA Scale (1–32)',
    abbreviation: 'IRCRA',
    category: 'grades_comp',
    standsFor: 'International Rock Climbing Research Association Numeric Grade',
    teenMeaning:
      'A universal 1-to-32 number line that lets the app compare Font, V-scale, French, and YDS grades cleanly in math and charts.',
    howToRead:
      'Checkpoints: IRCRA 15 ≈ V4 / 6B+ / 6c. IRCRA 18 ≈ V6 / 7A / 7a+. IRCRA 21 ≈ V8 / 7B+ / 7c+. IRCRA 24 ≈ V10 / 7C+ / 8a+.',
    aliases: ['numeric grade', 'draper 2015', 'grade scale'],
  },
  grade_scales: {
    id: 'grade_scales',
    term: 'Grade Scales',
    abbreviation: 'Grades',
    category: 'grades_comp',
    standsFor: 'Font, Hueco V-Scale, French Sport & YDS Conversions',
    teenMeaning:
      'Different gyms and crags use different grade systems (Font or V-scale for bouldering; French or YDS for lead). Switching the top toggle updates every grade in the app instantly.',
    howToRead:
      'Under the hood, CruxLab stores everything in IRCRA so your progress charts stay accurate no matter which scale you prefer.',
    aliases: ['conversion', 'boulder grade', 'lead grade'],
  },
  font_v_french: {
    id: 'font_v_french',
    term: 'Font / V-Scale / French',
    abbreviation: 'Font / V / Fr',
    category: 'grades_comp',
    standsFor: 'Fontainebleau (6A–8C+), Hueco V-Scale (VB–V17) & French Sport (5a–9c)',
    teenMeaning:
      'The three most common climbing grade scales worldwide. Font uses uppercase letters (7A, 7B+) for bouldering; V-Scale uses V0–V17 for bouldering; French uses lowercase letters (7a, 7b+) for lead routes.',
    howToRead:
      'Watch the capitalization: 7A (uppercase) = Font boulder (~V6), while 7a (lowercase) = French lead (~5.11d).',
    aliases: ['fontainebleau', 'hueco', 'vb', 'v-scale', 'french sport'],
  },
  yds: {
    id: 'yds',
    term: 'YDS',
    abbreviation: 'YDS',
    category: 'grades_comp',
    standsFor: 'Yosemite Decimal System (5.6–5.15d)',
    teenMeaning:
      'The standard North American grade system for roped lead and sport climbing routes, starting at 5.0 and adding a/b/c/d letters from 5.10 upward.',
    howToRead:
      'Quick equivalents: 5.11d ≈ 7a, 5.12b ≈ 7b, 5.13a ≈ 7c+, 5.13d ≈ 8b.',
    aliases: ['yosemite', '5.12', '5.13', 'american grades'],
  },
  flash_onsight_rp: {
    id: 'flash_onsight_rp',
    term: 'Flash / Onsight / Redpoint (RP)',
    abbreviation: 'FL / OS / RP',
    category: 'grades_comp',
    standsFor: 'First-Try Beta vs. Blind First-Try vs. Worked Send',
    teenMeaning:
      'Redpoint (RP) is your hardest worked send. Flash (boulder/lead with beta) and Onsight (lead with zero beta) measure how well you read routes and execute under comp pressure.',
    howToRead:
      'A big gap (>3 IRCRA points) between Redpoint and Flash/Onsight usually points to route-reading, pacing, or confidence—not just finger strength.',
    aliases: ['rp', 'flash', 'onsight', 'redpoint', 'send'],
  },
  ifsc: {
    id: 'ifsc',
    term: 'IFSC',
    abbreviation: 'IFSC',
    category: 'grades_comp',
    standsFor: 'International Federation of Sport Climbing',
    teenMeaning:
      'The worldwide governing body for competitive bouldering, lead, and speed climbing—including World Cups and the Olympic climbing format.',
    howToRead:
      'CruxLab’s Competition Prep tab uses official IFSC 100-point Boulder and 100-point Lead scoring rules (200 points Combined).',
    aliases: ['world cup', 'olympic', 'competition'],
  },
  ifsc_boulder: {
    id: 'ifsc_boulder',
    term: 'IFSC Boulder Format',
    abbreviation: 'IFSC Boulder',
    category: 'grades_comp',
    standsFor: '4 Boulders × 5-Minute Rotation (Tops, Zones & Attempts)',
    teenMeaning:
      'Competition bouldering gives you 4 or 5 minutes per problem to score Zones (10 pts) and Tops (25 pts), with small deductions for extra attempts.',
    howToRead:
      'Flashing or topping in 1–2 attempts beats topping in 6 attempts. Pacing your rest between burns is huge for preserving W\' in a 4-boulder round.',
    aliases: ['top', 'zone', 'attempts', 'rotation'],
  },
  ifsc_lead: {
    id: 'ifsc_lead',
    term: 'IFSC Lead Format',
    abbreviation: 'IFSC Lead',
    category: 'grades_comp',
    standsFor: '6-Minute Single-Attempt Route Scoring by Highpoint (0–100)',
    teenMeaning:
      'You get one 6-minute try on an unfamiliar route (after a 6-minute visual observation). Points scale up to 100 based on the highest hold reached, plus a bonus for sticking the top.',
    howToRead:
      'Climbing efficiently through the lower/mid sections saves your W\' battery so you still have power when you hit the upper crux.',
    aliases: ['highpoint', 'observation', 'lead comp'],
  },
  crux: {
    id: 'crux',
    term: 'Route Crux',
    abbreviation: 'Crux',
    category: 'grades_comp',
    standsFor: 'Hardest Sequence on a Climb',
    teenMeaning:
      'The toughest 3–8 moves on a boulder or lead route that demand your highest finger force, body tension, or power.',
    howToRead:
      'On lead, your chance of passing the crux depends on both how hard the crux is AND how much forearm battery you have left when you get there.',
    aliases: ['hardest move', 'key sequence'],
  },
  periodization: {
    id: 'periodization',
    term: 'Periodization',
    abbreviation: 'Periodization',
    category: 'planning',
    standsFor: 'Planned Cycling of Volume, Intensity & Recovery',
    teenMeaning:
      'Organizing your training into smart phases instead of climbing at random every day. You build a base, push strength or power, convert it to climbing, and peak when it counts.',
    howToRead:
      'CruxLab picks Block, Conjugate, or Linear models based on how many weeks you have until your goal and your age/experience.',
    aliases: ['training plan', 'phases', 'mesocycle'],
  },
  periodization_models: {
    id: 'periodization_models',
    term: 'Block / Conjugate / Linear',
    abbreviation: 'Models',
    category: 'planning',
    standsFor: 'Three Core Periodization Plan Structures',
    teenMeaning:
      'Linear builds one quality after another smoothly (great for beginners/youth). Block concentrates hard on one main target for 3–4 weeks at a time (great for breaking plateaus). Conjugate trains strength, power, and endurance side-by-side each week (great for frequent comps).',
    howToRead:
      'Leave the model on "Auto" in Plan Studio if you want CruxLab to pick the best structure for your timeline automatically.',
    aliases: ['block', 'conjugate', 'linear', 'undulating'],
  },
  macrocycle: {
    id: 'macrocycle',
    term: 'Macrocycle',
    abbreviation: 'Macrocycle',
    category: 'planning',
    standsFor: 'Full Multi-Week Training Season (4–24 Weeks)',
    teenMeaning:
      'The big-picture roadmap leading up to your target comp or project date, broken into distinct phases (like Base, Max Strength, Power/RFD, Endurance, and Taper).',
    howToRead:
      'Look at the phase timeline in Plan Studio to see what each block of weeks is trying to build before the next phase starts.',
    aliases: ['season', 'mesocycle', 'roadmap'],
  },
  microcycle: {
    id: 'microcycle',
    term: 'Microcycle',
    abbreviation: 'Microcycle',
    category: 'planning',
    standsFor: 'One Training Week (Sessions + Recovery Rhythm)',
    teenMeaning:
      'Your day-by-day weekly schedule. CruxLab alternates high-finger days with lower-finger technical, mobility, and prehab days so tendons stay fresh.',
    howToRead:
      'Check each week’s Total Load and Finger Load targets—every 3rd or 4th week drops down as a Deload week.',
    aliases: ['training week', 'weekly schedule'],
  },
  deload: {
    id: 'deload',
    term: 'Deload Week',
    abbreviation: 'Deload',
    category: 'planning',
    standsFor: 'Planned 30–40% Load Reduction Week',
    teenMeaning:
      'A lighter recovery week built into your plan every 3–4 weeks so your tendons, skin, and nervous system catch up and rebuild stronger.',
    howToRead:
      'Don’t skip deloads! You keep moving and climbing technically, just with fewer hard sets so fatigue drops before the next push.',
    aliases: ['recovery week', 'unload'],
  },
  taper: {
    id: 'taper',
    term: 'Taper',
    abbreviation: 'Taper',
    category: 'planning',
    standsFor: '10–14 Day Pre-Comp Volume Drop While Keeping Intensity Sharp',
    teenMeaning:
      'Cutting your total climbing volume by ~40–60% in the final 10–14 days before a big comp while keeping short, snappy moves so you feel light, springy, and rested.',
    howToRead:
      'Verify on the Banister chart that your Performance Index curves upward and peaks right on your target comp date.',
    aliases: ['peaking', 'pre-comp', 'sharpening'],
  },
  auto_regulation: {
    id: 'auto_regulation',
    term: 'Auto-Regulation (Green / Amber / Red)',
    abbreviation: 'Auto-Reg',
    category: 'planning',
    standsFor: 'Adjusting Today’s Plan Based on Daily Readiness',
    teenMeaning:
      'Plans are a map, not a cage. If your fingers feel stiff or you slept poorly, auto-regulation scales today’s sets or switches to recovery so you don’t dig a hole.',
    howToRead:
      'Green (≥70) = Full session. Amber (45–69) = −25% sets & ≤80% MVC cap. Red (<45 or stiff fingers) = 30 min mobility/recovery only.',
    aliases: ['autoregulate', 'traffic light', 'session adjustment'],
  },
  roi_limiter: {
    id: 'roi_limiter',
    term: 'Priority Limiters & ROI',
    abbreviation: 'ROI',
    category: 'planning',
    standsFor: 'Return on Investment — Biggest Bottlenecks & Expected Grade Gain',
    teenMeaning:
      'Shows which physical or technical skill is holding your climbing back the most right now, and how much grade gain you get from improving it by 10%.',
    howToRead:
      'Focus your extra energy on the #1 and #2 limiters—improving a weak link gives way faster grade gains than overtraining what you’re already great at.',
    aliases: ['return on investment', 'weak link', 'gap analysis', 'bottleneck'],
  },
  six_pillars: {
    id: 'six_pillars',
    term: '6-Pillar Profile',
    abbreviation: '6 Pillars',
    category: 'planning',
    standsFor: 'Max Hang, RFD, Critical Force, Pull Power, Flash/Mobility & W\'',
    teenMeaning:
      'The six core physical and tactical traits behind indoor bouldering and lead performance, plotted against benchmarks for your target grade.',
    howToRead:
      '100% on the radar chart = the typical norm for your target grade. Spikes >100% are your strengths; dips <90% are your best training opportunities.',
    aliases: ['radar chart', 'benchmark profile', 'pillars'],
  },
  arc_climbing: {
    id: 'arc_climbing',
    term: 'ARC Training',
    abbreviation: 'ARC',
    category: 'planning',
    standsFor: 'Aerobic Restoration & Capillarization',
    teenMeaning:
      'Easy, continuous climbing for 20–40 minutes with only a light forearm pump. It grows tiny blood vessels (capillaries) in your forearms so they clear pump faster on long lead routes.',
    howToRead:
      'Keep intensity very easy (RPE 4–5)—you should never get close to falling from pump. Used for Lead & Combined plans, skipped for Boulder-Only.',
    aliases: ['aerobic endurance', 'capillarization', 'easy mileage'],
  },
  four_by_four: {
    id: 'four_by_four',
    term: '4×4 Boulder Intervals',
    abbreviation: '4×4',
    category: 'planning',
    standsFor: '4 Boulders Back-to-Back × 4 Sets',
    teenMeaning:
      'A classic power-endurance drill: climb 4 moderately hard boulders in a row with no rest between them, rest 3–4 minutes, and repeat 4 times.',
    howToRead:
      'Pick problems ~2–3 grades below your max so you can finish all 4 rounds with good footwork rather than thrashing.',
    aliases: ['power endurance', 'intervals', 'density'],
  },
  byok: {
    id: 'byok',
    term: 'BYOK (API Key)',
    abbreviation: 'BYOK',
    category: 'coach_crosslab',
    standsFor: 'Bring Your Own Key',
    teenMeaning:
      'Means you paste your own DeepSeek API key in AI Coach Settings instead of paying a middleman subscription. Your key stays in your browser (or encrypted in your personal cloud vault when signed in).',
    howToRead:
      'No key? No problem—CruxLab automatically runs the Local Deterministic Coach using all the same sports-science tools for free.',
    aliases: ['api key', 'deepseek', 'local coach'],
  },
  cross_lab_sync: {
    id: 'cross_lab_sync',
    term: 'Cross-Lab Sync (Fieldwork & BiegaTak)',
    abbreviation: 'Cross-Lab',
    category: 'coach_crosslab',
    standsFor: '3-App Load Sharing Across CruxLab, Fieldwork & BiegaTak',
    teenMeaning:
      'Connects your climbing (CruxLab) with your strength & hangboard workouts (Fieldwork) and your running sessions (BiegaTak) so fatigue from one sport automatically protects you in the others.',
    howToRead:
      'You can independently turn Fieldwork load, BiegaTak load, or the Cross-Lab AI Agent on or off anytime in Coach Settings or Profile & Safety.',
    aliases: ['fieldwork', 'biegatak', 'blog universe', 'pawel-dos', '3-lab'],
  },
  peer_notes: {
    id: 'peer_notes',
    term: 'Peer Coach Notes (Handoffs)',
    abbreviation: 'Peer Notes',
    category: 'coach_crosslab',
    standsFor: 'Automated or Manual Coach Warnings Shared Between Labs',
    teenMeaning:
      'Short messages sent between CruxLab, Fieldwork, and BiegaTak—for example, telling your strength app to skip heavy hangs for 48 hours after a brutal crimping session.',
    howToRead:
      'Click "Acknowledge" once you have seen a note, or disable the Cross-Lab AI Agent in Settings if you prefer CruxLab to stay standalone.',
    aliases: ['handoff', 'cross-lab notes', 'agent'],
  },
  doi: {
    id: 'doi',
    term: 'DOI',
    abbreviation: 'DOI',
    category: 'coach_crosslab',
    standsFor: 'Digital Object Identifier',
    teenMeaning:
      'A permanent web ID link for a peer-reviewed scientific paper. Clicking a citation badge or DOI in the Research Base takes you straight to the original study.',
    howToRead:
      'Every training rule and formula in CruxLab links back to real climbing science studies via their DOI.',
    aliases: ['citation', 'study', 'research paper'],
  },
};

export const GLOSSARY_LIST: GlossaryEntry[] = Object.values(GLOSSARY_TERMS).sort((a, b) =>
  a.term.localeCompare(b.term),
);

export function getGlossaryTerm(id: GlossaryTermId): GlossaryEntry {
  return GLOSSARY_TERMS[id];
}

export function searchGlossaryEntries(
  query: string,
  category: GlossaryCategory | 'all' = 'all',
): GlossaryEntry[] {
  const q = query.trim().toLowerCase();
  return GLOSSARY_LIST.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (!q) return true;
    const haystack = [
      entry.term,
      entry.abbreviation ?? '',
      entry.standsFor,
      entry.teenMeaning,
      entry.howToRead,
      ...(entry.aliases ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}
