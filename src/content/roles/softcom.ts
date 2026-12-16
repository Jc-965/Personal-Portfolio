import type { RoleStory } from '../../components/roles/types.ts'

export const SOFTCOM: RoleStory = {
  id: 'softcom',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'SoftCom Lab, Cal Poly Pomona',
        'Machine Learning Research Intern',
        'Conducted computer vision research on automated exercise-form assessment for people with Parkinson’s disease, as part of a mobile care platform.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'pose estimation and motion analysis',
      lines: [
        'Developed a computer vision model that assesses exercise form from video.',
        'The model tracks joint positions across consecutive video frames to evaluate movement throughout each exercise repetition.',
      ],
      readout: ['Body-keypoint tracking', 'Temporal pose analysis'],
      callouts: [
        { text: 'Hover over a keypoint to see its name', anchor: 'joint' },
        { text: 'Temporal pose sequence', anchor: 'exposure' },
      ],
    },
    {
      key: 'impact',
      span: 1.6,
      eyebrow: 'evaluation and publication',
      lines: [
        'The model achieved 95.4% mean accuracy in controlled video trials.',
        'First-authored a peer-reviewed paper on a mobile Parkinson’s care platform, published in CS & IT-CSCP 2024.',
      ],
      callouts: [
        { text: 'One repetition, frame by frame', anchor: 'sequence' },
        { text: 'Model accuracy', anchor: 'caption' },
      ],
    },
  ],
  restLocal: [0.62, 0.9, 0.8],
  // The keypoint names in the world's skeleton order. The world shows one at a time, for the keypoint under the pointer.
  panels: ['nose', 'left shoulder', 'right shoulder', 'left elbow', 'right elbow', 'left wrist', 'right wrist', 'left hip', 'right hip', 'left knee', 'right knee', 'left ankle', 'right ankle'],
  // Mint glyph tint used during scene assembly.
  look: { tint: [0.52, 0.91, 0.74] },
  links: [],
  poster: {
    src: '/roles/softcom/poster.webp',
    alt: 'Visualization of body keypoints and joint angles across consecutive exercise frames.',
  },
  scene: () => import('../../components/roles/worlds/softcom.ts'),
}
