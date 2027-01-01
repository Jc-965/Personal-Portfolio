/**
 * ParkiWell's product story. Its facts come from the ParkiWell repository's README, ARCHITECTURE.md,
 * lib/Manage/editLog.dart, lib/services/, and packages/motion_engine.
 */
import type { TeardownStory } from './types.ts'
import { PARKIWELL_POSE } from './parkiwellPose.ts'

const SCREEN = { width: 1320, height: 2868 }

export const PARKIWELL: TeardownStory = {
  id: 'parkiwell',
  name: 'ParkiWell',
  acts: [
    {
      key: 'arrival',
      span: 1.7,
      backdrop: 0,
      lines: [
        'ParkiWell',
        'A mobile health application for people with Parkinson’s disease.',
        'ParkiWell combines symptom tracking, medication reminders, and guided speech and movement exercises in an offline-first Flutter application. Its interface is designed for people experiencing tremor and slowed movement.',
      ],
      callouts: [],
    },
    {
      key: 'hand',
      span: 1.3,
      backdrop: 1,
      lines: ['Accessible symptom logging.'],
      // Each callout describes the control its leader points to. The callouts are in screen order from the top, so
      // the leader lines never cross. The anchors are fractions measured on log.webp at 943 by 2048, so they also
      // hold at the native 1320 by 2868. Every control's left edge is at x 43 of 943, so u -0.94 puts the leader's
      // tip at x 28, 15 px left of it, and v is the control's vertical centre. Sources in lib/Manage/editLog.dart:
      // the severity chips are 48 pt tall (minHeight 48) and carry the five labels, the date picker runs from
      // firstDate 2000 to the present, and the Save button is disabled while a save is in flight.
      callouts: [
        { text: '48-point minimum touch targets', anchor: { plane: 'screen', u: -0.94, v: -0.04 } },
        { text: 'Five symptom severity levels', anchor: { plane: 'screen', u: -0.94, v: -0.15 } },
        { text: 'Log symptoms from earlier dates', anchor: { plane: 'screen', u: -0.94, v: -0.57 } },
        { text: 'Prevents duplicate saves', anchor: { plane: 'screen', u: -0.94, v: -0.85 } },
      ],
    },
    // At 4.2 viewport-heights each wide card holds in the spotlight for about 0.35 viewport-heights, each narrow
    // deck card holds at the centre for about 0.5, and the finished row rests for about 1.0 before the quiet act
    // folds it.
    { key: 'day', span: 4.2, backdrop: 0, lines: [], callouts: [] },
    // A brief pause between the screen overview and the exploded phone. At 1.4 viewport-heights the card row folds
    // over the act's first 60% (about 0.84 viewport-heights), and the edge-on phone then holds for about 0.5.
    { key: 'quiet', span: 1.4, backdrop: null, lines: [], callouts: [] },
    {
      key: 'glass',
      // The peak keeps the chapter's largest span, so it stays longer than the day act.
      span: 4.3,
      backdrop: null,
      lines: ['Offline data storage and synchronization.'],
      // Each callout names the part its leader points to, front to back: the display the wake lock keeps on (the
      // Home capture's top left corner), the Symptoms chart (its plot spans v -0.08 to -0.44), the sync replay loop
      // on the code layer, and the chassis frame.
      //
      // Anchor constraints:
      // - The first anchor is on the screen, not the cover glass. The glass's top corner is fanned to the right of
      //   the screen, and a leader to it would cross the capture's greeting.
      // - The code anchor stays at v -0.72. The charging coil shows through the translucent code layer above those
      //   lines, and an anchor inside the coil reads as a caption for it.
      // - Each anchor is lower and further left than the one above it, so the leaders, which turn at one shared x,
      //   never cross while the copy moves through the act.
      // - The chassis anchor is at v -0.8, below the code anchor. At v -0.66 the two leaders cross early in the act
      //   on tablets in portrait. An anchor on the logic board, in the chassis's top half, is above the others and
      //   crosses them as the copy leaves.
      //
      // Sources: lib/utils/session_wakelock.dart, which the exercise video (lib/Recovery/exerciseVideo.dart line 63),
      // speech practice (lib/Recovery/speechAudio.dart line 37), and both motion coach screens
      // (lib/motion_coach/motion_routine_screen.dart line 95 and motion_coach_screen.dart line 103) acquire, the
      // chart's Semantics label in lib/linechart.dart line 494, and ARCHITECTURE.md lines 47 and 48.
      callouts: [
        { text: 'Screen stays on during practice sessions', anchor: { plane: 'screen', u: -0.92, v: 0.86 } },
        { text: 'Screen-reader descriptions for symptom charts', anchor: { plane: 'screen', u: -0.92, v: -0.25 } },
        { text: 'Automatic sync when connectivity returns', anchor: { plane: 'code', u: -0.92, v: -0.72 } },
        { text: 'AES-256 local encryption, optional cloud backup', anchor: { plane: 'chassis', u: -0.95, v: -0.8 } },
      ],
    },
    {
      key: 'proof',
      // The readout finishes typing at about 0.49 of the act and holds for about 0.57 viewport-heights. The stack
      // closes over the act's last 20%, so the phone is fully reassembled when the coach act begins.
      span: 1.8,
      backdrop: null,
      // README and ARCHITECTURE.md sections 11 to 16: local tracking, AES-256-GCM storage,
      // optional account backup, and per-account access enforced by PostgreSQL row-level security.
      lines: [
        'Offline symptom and medication tracking',
        'AES-256 encrypted local storage',
        'Versioned sync with idempotent replay',
        'PostgreSQL row-level security',
      ],
      callouts: [],
    },
    {
      key: 'coach',
      span: 1.3,
      backdrop: 2,
      // MediaPipe's 33 landmarks, and camera feedback for 14 of the 17 exercises in the library (README). The accuracy
      // covers 542 repetitions by healthy adults in recorded video, compared with motion capture. The latency was
      // measured on an iPhone 17 Pro, from a frame reaching the app to the coaching decision. Camera frames and
      // landmarks stay on the device. Optional account backup contains derived results only.
      lines: [
        'Real-time 3D motion coach',
        'The on-device coach uses MediaPipe 3D pose tracking across 33 body landmarks to guide 14 seated and standing exercises.',
        'A custom Dart engine counts repetitions, scores range of motion, tempo, smoothness, and symmetry, and gives real-time spoken and haptic feedback.',
        'Repetition counting is 98% accurate against motion capture, with 29 ms p95 processing latency. Camera frames remain on the device.',
      ],
      callouts: [],
    },
    // The evening room is fully printed by 0.22 of the act. The phone holds its final pose, on the results screen,
    // from 0.50 to 0.66 (0.45 viewport-heights), and then the room begins to dissolve. The phone dissolves from 0.69
    // to 0.95 of the act, about 0.7 viewport-heights of scroll, before the stage unpins.
    {
      key: 'close', span: 2.8, backdrop: 3,
      lines: [
        'Independently designed and built with Flutter, a custom Dart motion engine, and Supabase.',
        'Release planned for iOS and Android.',
      ],
      callouts: [],
    },
  ],
  screens: [
    { key: 'welcome', src: '/ParkiWell/hd/welcome.webp', alt: 'ParkiWell welcome screen', ...SCREEN },
    { key: 'home', src: '/ParkiWell/hd/home.webp', alt: 'ParkiWell Home screen with symptom log and medication counts, a health patterns insight, and a symptom trend chart', ...SCREEN },
    { key: 'manage', src: '/ParkiWell/hd/manage.webp', alt: 'ParkiWell Manage screen with symptom logs and the medications scheduled for today', ...SCREEN },
    { key: 'recovery', src: '/ParkiWell/hd/recovery.webp', alt: 'ParkiWell Recovery screen with the weekly practice plan and the next session', ...SCREEN },
    { key: 'community', src: '/ParkiWell/hd/community.webp', alt: 'ParkiWell Community screen on the Resources tab', ...SCREEN },
    { key: 'log', src: '/ParkiWell/hd/log.webp', alt: 'ParkiWell symptom logging form with a note, five severity options from Very Mild to Very Severe, and date and time controls', ...SCREEN },
    { key: 'coach', src: '/ParkiWell/hd/coach.webp', alt: 'ParkiWell Motion coach screen with an on-device privacy notice, the weekly movement goal, and guided routines', ...SCREEN },
    { key: 'results', src: '/ParkiWell/hd/results.webp', alt: 'ParkiWell routine summary with a movement score of 81 out of 100 and a score for each step', ...SCREEN },
  ],
  // At 1280 px and wider the labels do not wrap, so at 1280 by 800 two neighbouring labels fit side by side only
  // within about 42 characters together, or the layout pushes one off centre (stage-labels.test.js).
  cards: [
    { screen: 'home', label: 'Symptom trends' },
    { screen: 'manage', label: 'Medication schedule' },
    { screen: 'recovery', label: 'Practice plans' },
    { screen: 'community', label: 'Peer support' },
  ],
  // The composite centres its window on the focus point, so a larger x moves the photograph's content left on
  // the screen. The window's overscan pins the y centre at every aspect up to 16:9, so only x places the subject.
  // At 1440 by 900 the window is 0.72 of a plate wide and its centre clamps to 0.404 to 0.596.
  //
  // - Hands: x puts the fingers (plate x 0.3 to 0.47) at about 0.27 to 0.51 of the frame width, in the gap
  //   between the callout column and the phone, with the mug's rim at the phone's left edge. At x 0.4 the grip and
  //   the mug's body are behind the phone. The levels run from 0.05 to 0.45, so the shadowed skin (linear 0.03 to
  //   0.1, a lightness of about 0.17 to 0.32) prints at full coverage.
  // - Chair: x moves the window's bright band of floor and wall off the coach figure's shoulder line.
  // - Evening: x puts the water glass at 0.32 to 0.42 of the width and the pill organiser's right half between
  //   the chips and the phone, and leaves the lamp out of frame.
  //
  // Each levels pair spans the room's own lit range. The plates are dim, and with the default range the glyph ramp
  // would use only its lower half.
  backdrops: [
    { src: '/ParkiWell/rooms/morning.webp', focus: [0.48, 0.62], levels: [0.12, 0.7] },
    { src: '/ParkiWell/rooms/hands.webp', focus: [0.47, 0.6], levels: [0.05, 0.45] },
    { src: '/ParkiWell/rooms/chair.webp', focus: [0.52, 0.5], levels: [0.1, 0.65] },
    { src: '/ParkiWell/rooms/evening.webp', focus: [0.42, 0.5], levels: [0.08, 0.6] },
  ],
  // Excerpt from the production replay loop. The omitted rejection handling is marked below.
  codeSource: 'lib/services/offline_sync_engine.dart',
  code: `final snapshot = pendingMutations;
for (var offset = 0; offset < snapshot.length; offset += batchSize) {
  final end = (offset + batchSize).clamp(0, snapshot.length);
  final batch = snapshot.sublist(offset, end);
  Set<String> acknowledged;
  try {
    acknowledged = await executor(batch);
  } catch (_) {
    break;
  }

  for (final mutation in batch) {
    if (acknowledged.contains(mutation.mutationId)) {
      _rejectionCounts.remove(mutation.mutationId);
      final current = _pendingByEntity[mutation.entityKey];
      if (current?.mutationId == mutation.mutationId) {
        _pendingByEntity.remove(mutation.entityKey);
        acknowledgedCount += 1;
      }
      continue;
    }
    // [...]
  }
  await _persist();
}`,
  pose: PARKIWELL_POSE,
  tags: ['Flutter', 'Dart', 'Python', 'MediaPipe', 'Supabase', 'PostgreSQL'],
  links: [
    { label: 'parkiwell.com', href: 'https://parkiwell.com' },
    { label: 'source', href: 'https://github.com/ParkiWell/ParkiWell' },
  ],
}
