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
        'Developed a computer vision model that assesses exercise form from video by tracking body keypoints across frames.',
        'Modeling the shoulders, elbows, and knees as a temporal sequence allows the model to evaluate each repetition in full.',
      ],
      readout: ['Body-keypoint tracking', 'Temporal pose analysis'],
      callouts: [
        { text: 'Hover over a keypoint to name it', anchor: 'joint' },
        { text: 'Temporal pose sequence', anchor: 'exposure' },
      ],
    },
    {
      key: 'impact',
      span: 1.6,
      eyebrow: 'research publication',
      lines: [
        'Evaluated the model in controlled video trials, where it achieved 95.4% mean accuracy.',
        'First-authored a peer-reviewed paper on a mobile Parkinson’s care platform, published in CS & IT-CSCP 2024.',
      ],
      callouts: [
        { text: 'One repetition, frame by frame', anchor: 'sequence' },
        { text: 'Reported evaluation result', anchor: 'caption' },
      ],
    },
  ],
  restLocal: [0.62, 0.9, 0.8],
  // The keypoint names in the world's skeleton order. The world shows one at a time, for the keypoint under the pointer.
  panels: ['nose', 'left shoulder', 'right shoulder', 'left elbow', 'right elbow', 'left wrist', 'right wrist', 'left hip', 'right hip', 'left knee', 'right knee', 'left ankle', 'right ankle'],
  // Pale mint glyphs, the colour of the plate's light, as the plate forms.
  look: { tint: [0.52, 0.91, 0.74] },
  links: [],
  poster: {
    src: '/roles/softcom/poster.webp',
    alt: 'A black glass photographic plate in a steel holder, on which a figure of body keypoints drawn in pale mint light performs one exercise repetition as a row of exposures over a measuring grid, with amber joint angles at the elbow and the knee',
  },
  scene: () => import('../../components/roles/worlds/softcom.ts'),
}
