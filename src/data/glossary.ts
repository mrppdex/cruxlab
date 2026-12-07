export type GlossaryTermId =
  | 'acwr'
  | 'acute_chronic'
  | 'srpe'
  | 'rpe'
  | 'fli'
  | 'banister'
  | 'ctl'
  | 'atl'
  | 'perf_index'
  | 'tau_decay'
  | 'critical_force'
  | 'w_prime'
  | 'giles_7_3'
  | 'multi_trial_ols'
  | 'r_squared'
  | 'tte'
  | 'rfd'
  | 'mvc'
  | 'max_hang'
  | 'phv'
  | 'maturity_offset'
  | 'epiphyseal_risk'
  | 'reds'
  | 'ircra'
  | 'grade_scales'
  | 'flash_onsight_rp'
  | 'periodization'
  | 'macrocycle'
  | 'microcycle'
  | 'deload'
  | 'taper'
  | 'auto_regulation'
  | 'roi_limiter'
  | 'six_pillars'
  | 'ifsc_boulder'
  | 'ifsc_lead'
  | 'crux'
  | 'grips'
  | 'a2_pulley'
  | 'antagonist'
  | 'monotony_strain'
  | 'readiness_score';

export interface GlossaryEntry {
  id: GlossaryTermId;
  term: string;
  standsFor: string;
  teenMeaning: string;
  howToRead: string;
}

export const GLOSSARY_TERMS: Record<GlossaryTermId, GlossaryEntry> = {
  acwr: {
    id: 'acwr',
    term: 'ACWR (EWMA)',
    standsFor: 'Acute-to-Chronic Workload Ratio (Exponentially Weighted)',
    teenMeaning:
      'Compares how hard you trained this past week to what your body is used to over the last month. Newer sessions count a bit more than older ones so sudden spikes show up right away.',
    howToRead:
      '0.8–1.3 = Sweet spot (building fitness safely). 1.3–1.5 = Caution (watch for finger soreness). >1.5 = Spike risk (back off volume or intensity). <0.8 = Underloading / recovering.',
  },
  acute_chronic: {
    id: 'acute_chronic',
    term: 'Acute / Chronic Load',
    standsFor: '7-Day Recent Load vs. 28-Day Rolling Baseline',
    teenMeaning:
      'Acute load is your short-term training stress from the last 7 days (like how tired your body feels right now). Chronic load is your 28-day fitness base (what your tendons and muscles are adapted to handle).',
    howToRead:
      'You want Acute and Chronic to rise slowly together. If Acute jumps way above Chronic (more than 1.3×), your fingers and joints are taking more stress than they are ready for.',
  },
  srpe: {
    id: 'srpe',
    term: 'sRPE',
    standsFor: 'Session Rating of Perceived Exertion',
    teenMeaning:
      'Your total workout score for a session. It multiplies how long you trained (in minutes) by how hard it felt (1 to 10).',
    howToRead:
      'A 60-min easy technique session at RPE 4 = 240 AU. A 90-min hard limit session at RPE 8 = 720 AU. Typical weekly totals for youth comp climbers sit around 1,500–2,800 AU.',
  },
  rpe: {
    id: 'rpe',
    term: 'RPE',
    standsFor: 'Rating of Perceived Exertion (1–10 Scale)',
    teenMeaning:
      'A simple 1-to-10 score for how hard a session felt overall, including both your muscles and your brain.',
    howToRead:
      '1–3 = Easy / recovery. 4–6 = Moderate / technical flow. 7–8 = Hard / productive training. 9–10 = All-out limit or comp round.',
  },
  fli: {
    id: 'fli',
    term: 'Finger Load Index (FLI)',
    standsFor: 'Climbing-Specific Finger Tendon Stress Score',
    teenMeaning:
      'Tracks how much stress went specifically into your finger pulleys and flexors, not just your whole body. Small edges and full crimps multiply the score way more than jugs or open-hand climbing.',
    howToRead:
      'Watch Finger ACWR separately from Total ACWR. You can feel totally fine cardio-wise while your Finger Load spikes if you spend a whole week on tiny crimps.',
  },
  banister: {
    id: 'banister',
    term: 'Banister Readiness',
    standsFor: 'Banister Impulse-Response Fitness–Fatigue Model',
    teenMeaning:
      'A math model that treats every workout as two competing waves: a slow-building Fitness wave and a fast-rising (but fast-fading) Fatigue wave. Your performance is Fitness minus Fatigue.',
    howToRead:
      'During heavy training blocks, Fatigue hides your Fitness. When you taper before a comp, Fatigue drops fast while Fitness stays high—making your Performance curve peak on comp day.',
  },
  ctl: {
    id: 'ctl',
    term: 'Fitness (CTL)',
    standsFor: 'Chronic Training Load (42-Day Slow Fitness Wave)',
    teenMeaning:
      'Your long-term climbing engine built over roughly 6 weeks of consistent sessions. It takes weeks to build, which is why it also sticks around when you take a short rest.',
    howToRead:
      'Higher CTL means a bigger fitness base. Aim for steady upward steps week to week rather than big jumps.',
  },
  atl: {
    id: 'atl',
    term: 'Fatigue (ATL)',
    standsFor: 'Acute Training Load (12-Day Fast Fatigue Wave)',
    teenMeaning:
      'How beat up your body and nervous system are from the last week or two of hard climbing. It spikes quickly after tough sessions and clears out quickly when you rest.',
    howToRead:
      'If Fatigue stays higher than Fitness for weeks, you will feel flat and heavy on the wall. A 4–7 day deload or 10–14 day taper drops ATL fast.',
  },
  perf_index: {
    id: 'perf_index',
    term: 'Perf Index',
    standsFor: 'Projected Performance Index (Fitness − Fatigue)',
    teenMeaning:
      'Your estimated "send readiness" on any given day, calculated by subtracting short-term Fatigue from long-term Fitness.',
    howToRead:
      'Negative or flat numbers during a hard training block are totally normal. You want Perf Index climbing into positive territory right on your target comp or project date.',
  },
  tau_decay: {
    id: 'tau_decay',
    term: 'Tau Decay (τ₁ / τ₂)',
    standsFor: 'Time Constants for Fitness (42d) & Fatigue (12d) Decay',
    teenMeaning:
      'Controls how fast Fitness and Fatigue fade when you stop training. Because Fatigue fades ~3.5× faster (12 days) than Fitness (42 days), resting for 10–14 days reveals your peak shape.',
    howToRead:
      'τ₁ = 42 days (Fitness stays around). τ₂ = 12 days (Fatigue clears fast). That gap is the whole secret behind why tapering works.',
  },
  critical_force: {
    id: 'critical_force',
    term: 'Critical Force (CF)',
    standsFor: 'Aerobic Finger Endurance Threshold',
    teenMeaning:
      'The heaviest force your fingers can hold and release over and over without getting pumped out. Think of it as your forearm aerobic ceiling—crucial for long lead routes and back-to-back boulder attempts.',
    howToRead:
      'Measured in kg and % of body weight (% BW). Most strong youth comp climbers sit around 40–55% BW on a 20mm edge; higher CF means slower pump on routes.',
  },
  w_prime: {
    id: 'w_prime',
    term: "W' (W-Prime)",
    standsFor: 'Anaerobic Finger Work Capacity Above Critical Force',
    teenMeaning:
      "Your forearm \"turbo battery\" above Critical Force. Every time you pull harder than your CF on a crux sequence, you drain W'; when you shake out on a jug below CF, you slowly recharge it.",
    howToRead:
      "Measured in kg·s (impulse). A bigger W' lets you survive longer hard crux sequences (like 8–12 intense moves in a row) before your forearms blow up.",
  },
  giles_7_3: {
    id: 'giles_7_3',
    term: 'Giles 7s:3s Protocol',
    standsFor: '24-Rep All-Out Intermittent Hangboard Test (7s Hang / 3s Rest)',
    teenMeaning:
      'A 4-minute finger endurance test where you pull as hard as you can for 7 seconds, rest 3 seconds, and repeat 24 times. Your force drops at first and then flattens out at your Critical Force.',
    howToRead:
      "The flat plateau at the end (last 6 reps) equals your Critical Force, and the extra force you pulled above that line adds up to your W' battery.",
  },
  multi_trial_ols: {
    id: 'multi_trial_ols',
    term: 'Multi-Trial OLS',
    standsFor: 'Ordinary Least Squares Regression Across 3–4 Exhaustive Hangs',
    teenMeaning:
      'An alternative way to find Critical Force and W\': you do 3 or 4 separate hangs to failure at different weights and fit a straight line to Force vs. 1/Time.',
    howToRead:
      'Where the line crosses the vertical axis = Critical Force (kg). The slope of the line = W\' (kg·s). Check R² to see how clean your test data was.',
  },
  r_squared: {
    id: 'r_squared',
    term: 'R² (Fit Quality)',
    standsFor: 'Coefficient of Determination (0.00 to 1.00)',
    teenMeaning:
      'Tells you how cleanly your test points line up with the math curve. Closer to 1.00 means super consistent pacing and reliable numbers.',
    howToRead:
      'R² ≥ 0.90 = Great, trustworthy test. 0.80–0.89 = Decent, usable. <0.80 = Noisy data (maybe one trial was cut short by skin or grip slip—consider retesting).',
  },
  tte: {
    id: 'tte',
    term: 'Time to Exhaustion (TTE)',
    standsFor: 'Predicted Seconds Until Forearm Failure at a Given Force',
    teenMeaning:
      'Estimates how many seconds you can hang onto a hold at a specific % of your body weight before your W\' battery hits zero.',
    howToRead:
      'At forces below your Critical Force, TTE is very long (aerobic). Above CF, TTE shrinks fast—e.g. pulling 15 kg above CF with a 1,500 kg·s W\' gives ~100s total work.',
  },
  rfd: {
    id: 'rfd',
    term: 'RFD (200ms)',
    standsFor: 'Rate of Force Development in the First 0.2 Seconds',
    teenMeaning:
      'How fast your fingers can snap onto a hold and reach high force—like latching a deadpoint or dynamic boulder move before your feet cut.',
    howToRead:
      'Measured in kg/s (or % BW/s). High max hang strength doesn’t automatically mean fast RFD; explosive finger pulls and campus/board moves train this.',
  },
  mvc: {
    id: 'mvc',
    term: 'MVC (% MVC)',
    standsFor: 'Maximal Voluntary Contraction',
    teenMeaning:
      '100% of the peak finger force you can produce on a given edge right now. Training percentages (like 80% MVC) scale workouts to your exact strength.',
    howToRead:
      '85–95% MVC = Max strength hangs. 60–75% MVC = Endurance / repeaters. ≤80% MVC = Safe cap on Amber readiness days or during growth spurts.',
  },
  max_hang: {
    id: 'max_hang',
    term: '7s Max Hang (% BW)',
    standsFor: 'Peak 7-Second Hang Force Relative to Body Weight',
    teenMeaning:
      'The heaviest total load (your body weight + added weight, or minus pulley assistance) you can hold for 7 seconds on a 20mm edge in a half-crimp.',
    howToRead:
      'Divided by your body weight as % BW: ~110–125% BW is solid V6–V8 / 7a–7b+ territory; 135–160%+ BW aligns with V10–V13 / 8a–8b+ female benchmarks.',
  },
  phv: {
    id: 'phv',
    term: 'PHV',
    standsFor: 'Peak Height Velocity (Teen Growth Spurt Peak)',
    teenMeaning:
      'The fastest phase of your teen height growth spurt. Bones lengthen faster than tendons and growth plates harden, so your finger joints need extra protection right around this window.',
    howToRead:
      'Pre-PHV = before growth spurt (< -1.0y). Circa-PHV = right in the growth spurt (-1.0y to +1.0y, highest growth-plate sensitivity). Post-PHV = growth plates closing (> +1.0y).',
  },
  maturity_offset: {
    id: 'maturity_offset',
    term: 'Maturity Offset',
    standsFor: 'Estimated Years Before (−) or After (+) Peak Height Velocity',
    teenMeaning:
      'Shows where you are relative to your peak growth spurt using your age, height, and (optionally) sitting height. Negative means before peak growth; positive means after.',
    howToRead:
      'Between -1.0y and +1.0y is the Circa-PHV caution zone where heavy full-crimp hangs and weighted double-dynos are automatically blocked.',
  },
  epiphyseal_risk: {
    id: 'epiphyseal_risk',
    term: 'Growth-Plate (Epiphyseal) Risk',
    standsFor: 'Finger Joint Growth-Plate Stress & Fracture Risk Level',
    teenMeaning:
      'In teen climbers, the growth plates at the base of the middle finger bones are softer than adult bone. Too much full-crimping or sudden load spikes can irritate or injure them.',
    howToRead:
      'Low = standard smart progression. Moderate = cap full-crimp volume & keep ≥48h between heavy finger days. High = strict ban on weighted full crimps & double-dyno campus.',
  },
  reds: {
    id: 'reds',
    term: 'REDs (IOC 2023)',
    standsFor: 'Relative Energy Deficiency in Sport',
    teenMeaning:
      'Happens when a climber trains hard without eating enough fuel to cover both workouts and normal teen growth, hormones, and bone health. It tanks recovery, mood, and bone strength.',
    howToRead:
      'CruxLab enforces the IOC 2023 REDs guardrail: it NEVER recommends weight loss or calorie cutting, and prioritizes fueling, sleep, and sustainable load.',
  },
  ircra: {
    id: 'ircra',
    term: 'IRCRA Scale (1–32)',
    standsFor: 'International Rock Climbing Research Association Numeric Grade',
    teenMeaning:
      'A universal 1-to-32 number line that lets the app compare Font, V-scale, French, and YDS grades cleanly in math and charts.',
    howToRead:
      'Example checkpoints: IRCRA 15 ≈ V4 / 6B+ / 6c. IRCRA 18 ≈ V6 / 7A / 7a+. IRCRA 21 ≈ V8 / 7B+ / 7c+. IRCRA 24 ≈ V10 / 7C+ / 8a+.',
  },
  grade_scales: {
    id: 'grade_scales',
    term: 'Grade Scales',
    standsFor: 'Font, Hueco V-Scale, French Sport & YDS Conversions',
    teenMeaning:
      'Different gyms and crags use different grade systems (Font or V-scale for bouldering; French or YDS for lead). Switching the top toggle updates every grade in the app instantly.',
    howToRead:
      'Under the hood, CruxLab stores everything in IRCRA so your progress charts stay accurate no matter which scale you prefer.',
  },
  flash_onsight_rp: {
    id: 'flash_onsight_rp',
    term: 'Flash / Onsight / Redpoint',
    standsFor: 'First-Try Beta vs. Blind First-Try vs. Worked Send',
    teenMeaning:
      'Redpoint is your hardest worked send. Flash (boulder/lead with beta) and Onsight (lead with zero beta) measure how well you read routes and execute under comp pressure.',
    howToRead:
      'A big gap (>3 IRCRA points) between Redpoint and Flash/Onsight usually points to route-reading, pacing, or confidence—not just finger strength.',
  },
  periodization: {
    id: 'periodization',
    term: 'Periodization',
    standsFor: 'Planned Cycling of Volume, Intensity & Recovery',
    teenMeaning:
      'Organizing your training into smart phases instead of climbing at random every day. You build a base, push strength or power, convert it to climbing, and peak when it counts.',
    howToRead:
      'CruxLab picks Block, Conjugate, or Linear models based on how many weeks you have until your goal and your age/experience.',
  },
  macrocycle: {
    id: 'macrocycle',
    term: 'Macrocycle',
    standsFor: 'Full Multi-Week Training Season (4–24 Weeks)',
    teenMeaning:
      'The big-picture roadmap leading up to your target comp or project date, broken into distinct phases (like Base, Max Strength, Power/RFD, Endurance, and Taper).',
    howToRead:
      'Look at the phase timeline in Plan Studio to see what each block of weeks is trying to build before the next phase starts.',
  },
  microcycle: {
    id: 'microcycle',
    term: 'Microcycle',
    standsFor: 'One Training Week (Sessions + Recovery Rhythm)',
    teenMeaning:
      'Your day-by-day weekly schedule. On 6-day weeks, CruxLab alternates high-finger days with lower-finger technical, mobility, and prehab days so tendons stay fresh.',
    howToRead:
      'Check each week’s Total Load and Finger Load targets—every 3rd or 4th week drops down as a Deload week.',
  },
  deload: {
    id: 'deload',
    term: 'Deload Week',
    standsFor: 'Planned 30–40% Load Reduction Week',
    teenMeaning:
      'A lighter recovery week built into your plan every 3–4 weeks so your tendons, skin, and nervous system catch up and rebuild stronger.',
    howToRead:
      'Don’t skip deloads! You keep moving and climbing technically, just with fewer hard sets so fatigue drops before the next push.',
  },
  taper: {
    id: 'taper',
    term: 'Taper',
    standsFor: '10–14 Day Pre-Comp Volume Drop While Keeping Intensity Sharp',
    teenMeaning:
      'Cutting your total climbing volume by ~40–60% in the final 10–14 days before a big comp while keeping short, snappy moves so you feel light, springy, and rested.',
    howToRead:
      'Verify on the Banister chart that your Performance Index curves upward and peaks right on your target comp date.',
  },
  auto_regulation: {
    id: 'auto_regulation',
    term: 'Auto-Regulation (Green / Amber / Red)',
    standsFor: 'Adjusting Today’s Plan Based on Daily Readiness',
    teenMeaning:
      'Plans are a map, not a cage. If your fingers feel stiff or you slept poorly, auto-regulation scales today’s sets or switches to recovery so you don’t dig a hole.',
    howToRead:
      'Green (≥70) = Full session. Amber (45–69) = -25% sets & ≤80% MVC cap. Red (<45 or stiff fingers) = 30 min mobility/recovery only.',
  },
  roi_limiter: {
    id: 'roi_limiter',
    term: 'Priority Limiters & ROI',
    standsFor: 'Biggest Performance Bottlenecks & Grade Return-on-Investment',
    teenMeaning:
      'Shows which physical or technical skill is holding your climbing back the most right now, and how much grade gain you get from improving it by 10%.',
    howToRead:
      'Focus your extra energy on the #1 and #2 limiters—improving a weak link gives way faster grade gains than overtraining what you’re already great at.',
  },
  six_pillars: {
    id: 'six_pillars',
    term: '6-Pillar Profile',
    standsFor: 'Max Hang, RFD, Critical Force, Pull Power, Flash/Mobility & W\'',
    teenMeaning:
      'The six core physical and tactical traits behind indoor bouldering and lead performance, plotted against benchmarks for your target grade.',
    howToRead:
      '100% on the radar chart = the typical norm for your target grade. Spikes >100% are your strengths; dips <90% are your best training opportunities.',
  },
  ifsc_boulder: {
    id: 'ifsc_boulder',
    term: 'IFSC Boulder Format',
    standsFor: '4 Boulders × 5-Minute Rotation (Tops, Zones & Attempts)',
    teenMeaning:
      'Competition bouldering gives you 4 or 5 minutes per problem to score Zones (10 pts) and Tops (25 pts), with small deductions for extra attempts.',
    howToRead:
      'Flashing or topping in 1–2 attempts beats topping in 6 attempts. Pacing your rest between burns is huge for preserving W\' in a 4-boulder round.',
  },
  ifsc_lead: {
    id: 'ifsc_lead',
    term: 'IFSC Lead Format',
    standsFor: '6-Minute Single-Attempt Route Scoring by Highpoint (0–100)',
    teenMeaning:
      'You get one 6-minute try on an unfamiliar route. Points scale up to 100 based on the highest hold reached, plus a bonus for sticking the top.',
    howToRead:
      'Climbing efficiently through the lower/mid sections saves your W\' battery so you still have power when you hit the upper crux.',
  },
  crux: {
    id: 'crux',
    term: 'Route Crux',
    standsFor: 'Hardest Sequence on a Climb',
    teenMeaning:
      'The toughest 3–8 moves on a boulder or lead route that demand your highest finger force, body tension, or power.',
    howToRead:
      'On lead, your chance of passing the crux depends on both how hard the crux is AND how much forearm battery you have left when you get there.',
  },
  grips: {
    id: 'grips',
    term: 'Grip Types',
    standsFor: 'Half Crimp, Open Hand, Full Crimp, Pinch & Sloper',
    teenMeaning:
      'Different ways your fingers grab holds. Half-crimp and open-hand drag are safer for teen tendons; full-crimp (thumb-locked) puts much higher stress on the A2 pulley.',
    howToRead:
      'In training, use half-crimp or open-hand for hangboarding and save full-crimp for rare, well-rested outdoor/comp sends.',
  },
  a2_pulley: {
    id: 'a2_pulley',
    term: 'A2 Pulley',
    standsFor: 'Main Tendon Sheath at the Base of Each Finger',
    teenMeaning:
      'The tough fibrous band holding your flexor tendon tight against the bone near your palm. It’s the #1 most commonly tweaked finger structure in climbers.',
    howToRead:
      'Sharp pain or tenderness at the palm-side base of a finger is a red flag—stop crimping, switch to open-hand/recovery, and rest.',
  },
  antagonist: {
    id: 'antagonist',
    term: 'Antagonist & Prehab',
    standsFor: 'Opposing Muscles (Push, Finger Extensors, Scapular Stabilizers)',
    teenMeaning:
      'Climbing works your pulling muscles super hard. Training the opposite muscles (push-ups, wrist/finger extensions, rotator cuff work) keeps shoulders, elbows, and fingers balanced.',
    howToRead:
      'Do 10–15 minutes of antagonist and mobility work 2× per week to prevent elbow tendinitis and shoulder impingement.',
  },
  monotony_strain: {
    id: 'monotony_strain',
    term: 'Monotony & Strain',
    standsFor: 'Foster’s Daily Load Variability & Cumulative Weekly Stress',
    teenMeaning:
      'Monotony measures whether every day of your week feels the exact same hardness. Strain multiplies your weekly load by Monotony—doing medium-hard every single day with no easy days drives Strain sky-high.',
    howToRead:
      'Keep Monotony < 2.0 by mixing hard days with genuinely easy/recovery days. High Strain (>4,000–6,000 AU) predicts illness and burnout.',
  },
  readiness_score: {
    id: 'readiness_score',
    term: 'Readiness Score (0–100)',
    standsFor: 'Composite Daily Check-In (Sleep, Finger Freshness, Skin, Drive, Soreness)',
    teenMeaning:
      'A quick morning 1–5 check-in converted into a 0–100 score. Finger stiffness counts extra heavily because tendons recover slower than muscles.',
    howToRead:
      '70–100 = Green (full session). 45–69 = Amber (trim volume & cap intensity). <45 = Red (recovery/mobility only).',
  },
};

export function getGlossaryTerm(id: GlossaryTermId): GlossaryEntry {
  return GLOSSARY_TERMS[id];
}
