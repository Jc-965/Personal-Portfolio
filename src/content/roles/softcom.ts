/**
 * Exercise-assessment research and its publication, grounded in the supplied resumes. The accuracy figure is always
 * tied to the controlled video trials, and the copy makes no clinical claim.
 */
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
        'I researched how computer vision can give people with Parkinson’s feedback on their exercise form, as part of a mobile care platform.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'understanding the movement',
      lines: [
        'I developed a computer vision model that evaluates exercise form from video.',
        'It tracks body keypoints such as the shoulders, elbows, and knees from frame to frame, so it can judge form across a whole movement.',
      ],
      readout: ['95.4% mean accuracy in controlled video trials'],
      callouts: [
        { text: 'Hover or tap a keypoint to see its name', anchor: 'joint' },
        { text: 'Earlier poses stay on the plate as exposures', anchor: 'exposure' },
      ],
    },
    {
      key: 'impact',
      span: 1.6,
      eyebrow: 'sharing the research',
      lines: [
        'The model reached 95.4% mean accuracy in controlled video trials.',
        'I’m the first author of the peer-reviewed paper on this work (CS & IT-CSCP 2024).',
      ],
      callouts: [
        { text: 'One repetition, pose by pose', anchor: 'sequence' },
        { text: 'The result is printed on the plate', anchor: 'caption' },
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
