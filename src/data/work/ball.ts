// Emotiballs process book, adapted from the InDesign deck (process-books-src/ball/, slides 3–17; the
// second copy of each duplicate slide). Copy is the deck's, with typos fixed. Order differs from the
// deck: primary research sits with market research, and an ideation slot follows the research.
//
// Coming later (slots show while showPlaceholders is true): silicone process photos, feature GIFs,
// ideation sketches, persona face sketches, per-ball renders + counterweight sections, CAD exploded
// view, final hero render.
import type { ImageMetadata } from 'astro';
import type { Ball, Img, WorkPage } from './types';
import { PROJECTS } from '../projects';
import child from '../../assets/work/ball/child-playing.jpg';
import prototypes from '../../assets/work/ball/prototypes-on-hands.jpg';
import closeup from '../../assets/work/ball/closeup-render.jpg';
import fourBalls from '../../assets/work/ball/four-balls.jpg';
import insideOut from '../../assets/work/ball/inside-out-colors.jpg';

const project = PROJECTS.find((p) => p.id === 'ball')!;

// TBD: source for the stat (shown under it once set).
const STAT_SOURCE: string | undefined = undefined;

// Market research moodboard, rebuilt from the images in the deck's nested TOYMOODBOARD.indd.
const moodFiles = import.meta.glob<{ default: ImageMetadata }>('../../assets/work/ball/mood/*', { eager: true });
const moodAlt = [
  'Emotion hand puppets in five colours, each with a different face',
  'Emotional Baggage canvas bag with plush emotion stress balls',
  'Four emotion sensory bottles labelled happy, sad, scared and angry',
  'Round emotion pillows with colour-coded lists of feelings',
  'A stack of blocks printed with emotion faces',
  'Four textured sensory balls',
  'Ask and Answer social skills card games',
  'My Feelings bean bags with emotion faces and a drawstring bag',
  'Conversation cubes printed with social prompts',
  'Foam cubes with emotion faces and feelings questions',
  'A set of small emotion figures with photo cards',
  'A child sorting emotion figures at a classroom table',
  'A wooden puzzle of emotion shapes: happy, sad, angry and scared',
  'Mesh-covered squishy stress balls',
  'A box of plush emotion balls with a labelled feelings chart',
  'A storytelling game pairing character cards with emotion blocks',
];
const mood: Img[] = Object.keys(moodFiles)
  .sort()
  .map((k, i) => ({ src: moodFiles[k].default, alt: moodAlt[i] ?? 'Existing SEL toy' }));

const balls: Ball[] = [
  {
    id: 'anxiety',
    name: 'Anxiety',
    color: '#3E9E78',
    colorName: 'Green',
    durometer: 20,
    hardness: 'Medium',
    bounce: 'Unpredictable and erratic, from an offset internal counterweight',
    bounceLevel: 3,
    texture: 'Squiggly lines',
    spot: { x: 60.4, y: 46.4, r: 11 },
    slots: [
      { label: 'Anxiety ball render', ratio: '1 / 1' },
      { label: 'Counterweight section', note: 'Offset weight', ratio: '1 / 1' },
    ],
  },
  {
    id: 'zen',
    name: 'Zen',
    color: '#A23AA0',
    colorName: 'Deep magenta',
    durometer: 15,
    hardness: 'Medium soft',
    bounce: 'Low, damped by a central internal counterweight',
    bounceLevel: 1,
    texture: 'Parallel ridges, like a zen garden',
    spot: { x: 59.6, y: 74.7, r: 11 },
    slots: [
      { label: 'Zen ball render', ratio: '1 / 1' },
      { label: 'Counterweight section', note: 'Central weight', ratio: '1 / 1' },
    ],
  },
  {
    id: 'anger',
    name: 'Anger',
    color: '#D63B3B',
    colorName: 'Red',
    durometer: 30,
    hardness: 'Hard',
    bounce: 'Energetic, hard to control',
    bounceLevel: 4,
    texture: 'Spiky protrusions',
    spot: { x: 78.7, y: 32.4, r: 12.5 },
    slots: [{ label: 'Anger ball render', ratio: '1 / 1' }],
  },
  {
    id: 'sadness',
    name: 'Sadness',
    color: '#3E63B4',
    colorName: 'Blue',
    durometer: 10,
    hardness: 'Soft',
    bounce: 'Very low: meant to be held, not bounced',
    bounceLevel: 0,
    texture: 'Cracked, weathered',
    note: 'The first physical prototype cast Sadness in yellow; the renders explore blue.',
    spot: { x: 79, y: 62.3, r: 11.5 },
    slots: [{ label: 'Sadness ball render', ratio: '1 / 1' }],
  },
];

export const BALL: WorkPage = {
  id: 'ball',
  title: 'Emotiballs',
  category: 'SEL Education Toy',
  year: '2025',
  summary:
    'A set of social-emotional learning (SEL) toys designed to nonverbally teach children about different emotions, their signs, and their manifestations. For use by all groups, but designed with particular focus on children displaying symptoms of Autism Spectrum Condition (ASC), or generally struggling with social integration and sympathy for peers.',
  facts: [
    ['Duration', '~6 weeks'],
    ['Disciplines', ['Industrial Design', 'Physical Goods', 'Education', 'Designing for disabilities']],
  ],
  // TBD: swap for the final hero render once supplied (the landing page's render for now).
  hero: {
    src: project.image,
    srcSmall: project.image.replace(/\.webp$/, '-800.webp'),
    width: project.width,
    height: project.height,
    alt: project.alt,
  },
  accent: project.accent,
  showPlaceholders: true,
  blocks: [
    {
      type: 'quote',
      label: 'Design challenge',
      text: 'How might we design an intuitive physical play experience for early childhood—ages 4 to 7—that balances a child’s desire for fun and sensory discovery with a caregiver’s focus on foundational cognitive, physical, or socio-emotional growth?',
    },
    {
      type: 'timeline',
      phases: [
        { name: 'Phase 1', duration: '3 weeks', items: ['Project kickoff', 'Market research', 'Concept development'] },
        { name: 'Phase 2', duration: '3 weeks', items: ['Prototyping', 'Silicone testing', 'Functional play'] },
        {
          name: 'Phase 3',
          duration: 'Future',
          items: ['Literature review', 'Feature expansion', 'Primary testing & iteration'],
          href: '#next-steps',
          future: true,
        },
      ],
    },

    { type: 'section', id: 'problem', label: 'Problem', title: 'Why it matters' },
    {
      type: 'stat',
      value: '1 in 30',
      text: 'children is autistic, and about half of autistic kids show clinical-level emotional reactivity.',
      source: STAT_SOURCE,
    },
    {
      type: 'sequence',
      image: { src: child, alt: 'Black and white photo of a young child crouching in sand beside a ball', caption: 'Photo: Rowen Smith, Unsplash' },
      steps: [
        {
          label: 'Problem',
          text: [
            'A growing number of children are unable to integrate into traditional social environments in school and beyond.',
            'They feel left out and overly dependent on family or remedial teachers.',
            'Kids with autism are disproportionately affected by poor SEL skills.',
          ],
        },
        {
          label: 'Pain points',
          chips: [
            'Identifying own and others’ feelings',
            'Understanding body language',
            'Sympathy for others',
            'Expressing appropriate responses and actions',
            'Conversational proficiency',
            'Understanding what gives rise to different emotions',
          ],
        },
        {
          label: 'Primary focus',
          text: ['Improve a child’s emotion recognition and expression through a fun, repeatable, and instructional toy.'],
        },
      ],
    },

    { type: 'section', id: 'research', label: 'Research', title: 'What does playful learning look like in 2025?' },
    { type: 'gallery', title: 'Market research', images: mood },
    {
      type: 'prose',
      text: [
        'Current toys targeted at children with ASC mainly solve other, related challenges. They use a reactive approach to manage SEL challenges once they are discovered.',
      ],
    },
    { type: 'chips', label: 'What existing toys address', items: ['Desensitization', 'Motor skills', 'Anxiety and mood disorders', 'Executive function'] },
    {
      type: 'quote',
      text: 'Current toys are reactive, not proactive.',
      follow: [
        'What if we started before symptoms appear?',
        'What if we treated SEL as a skill that could be trained, not an ailment to be remediated?',
      ],
    },
    {
      type: 'cards',
      columns: 2,
      items: [
        {
          kicker: 'Interviewee A',
          title: 'Learning disability specialist, autism practitioner',
          points: [
            'Encourage multi-sensory play.',
            '“The best play involves coming up with ideas, strategies, and mechanisms for play individually or in small groups.”',
            'Somatic learning theory: an educational and developmental approach centered on acquiring knowledge and improving physical function through first-person internal bodily awareness, sensory perception, and conscious movement.',
          ],
          slot: { label: 'Persona sketch', ratio: '1 / 1' },
        },
        {
          kicker: 'Interviewee B',
          title: 'Mother, substitute teacher',
          points: [
            'Keep the product simple and low-tech.',
            'Non-directed play is crucial.',
            'Encourage outdoor play.',
            'Encourage as few screens as possible.',
          ],
          slot: { label: 'Persona sketch', ratio: '1 / 1' },
        },
      ],
    },

    { type: 'section', id: 'insights', label: 'Insights', title: 'Bridging the gap between play and remediation' },
    {
      type: 'numbered',
      items: [
        'SEL tends to get sparser, less playful, and more instructional as user age increases.',
        'Few products effectively bridge the gap between fun and instruction.',
        'SEL toys are seldom “repeatable”, catering more to one-time mechanics.',
        'Nearly all products use iconography or written forms of instruction, limiting instruction to a visual language.',
      ],
    },

    { type: 'section', id: 'ideation', label: 'Ideation', title: 'Ideation' },
    {
      type: 'slots',
      layout: 'strip',
      slots: [
        { label: 'Sketch', ratio: '4 / 3' },
        { label: 'Sketch', ratio: '4 / 3' },
        { label: 'Sketch', ratio: '4 / 3' },
        { label: 'Sketch', ratio: '4 / 3' },
        { label: 'Sketch', ratio: '4 / 3' },
      ],
    },

    { type: 'section', id: 'objectives', label: 'Objectives', title: 'Key design objectives' },
    {
      type: 'cards',
      columns: 3,
      items: [
        {
          kicker: '1',
          title: 'Dual-stakeholder alignment',
          lead: 'Be genuinely useful, without being boring.',
          text: 'Seamlessly integrate pedagogical milestones (physical motor skills, cognitive development, or socio-emotional learning) into open-ended play without feeling prescriptive or didactic.',
        },
        {
          kicker: '2',
          title: 'Age-appropriate ergonomics',
          lead: 'Invite kids to play by meeting them where they are.',
          text: 'Develop forms, tactile interfaces, and physical scales proportioned specifically for early childhood anthropometrics and dexterity.',
        },
        {
          kicker: '3',
          title: 'Extended engagement',
          lead: 'Make play fun, even on the 1000th time.',
          text: 'Establish intuitive, repeatable play patterns that evolve alongside the child’s expanding developmental capabilities.',
        },
      ],
    },
    { type: 'image', bleed: true, image: { src: closeup, alt: 'Close-up render of the four balls: ridged magenta, swirled green, spiked red and cracked blue' } },

    { type: 'section', id: 'material', label: 'Material', title: 'Silicone. Why?' },
    {
      type: 'prose',
      text: [
        'Silicone allows for precise and repeatable form-making through molds.',
        'It enables tuning of material properties such as durometer, energy return, bounciness, and surface texture.',
        'And it’s accessible for DIY and prototyping.',
      ],
    },
    { type: 'durometer', label: 'Each ball’s hardness on the Shore A scale', max: 40, balls },
    {
      type: 'slots',
      layout: 'grid',
      label: 'Silicone process',
      slots: [
        { label: 'Process photo', ratio: '4 / 3' },
        { label: 'Process photo', ratio: '4 / 3' },
        { label: 'Process photo', ratio: '4 / 3' },
        { label: 'Process photo', ratio: '4 / 3' },
        { label: 'Process photo', ratio: '4 / 3' },
      ],
    },
    {
      type: 'slots',
      layout: 'grid',
      label: 'Features in motion',
      slots: [
        { label: 'Feature GIF', note: 'Looping video', ratio: '16 / 9' },
        { label: 'Feature GIF', note: 'Looping video', ratio: '16 / 9' },
      ],
    },

    { type: 'section', id: 'design', label: 'Design', title: '4 balls, 4 distinct functionalities', intro: 'Each represents an emotion.' },
    {
      type: 'figure',
      label: 'Semiotics and the psychology of colour',
      // Drafted from the deck's unfinished sentence; edit freely.
      text: [
        'Colour choice is a difficult topic, with diverging research on which colours children link to which emotions. The recent Inside Out films have made great strides in the field and serve as a contemporary example of established colour research for children.',
      ],
      image: { src: insideOut, alt: 'Inside Out character posters: Disgust in green, Fear in purple, Joy in yellow, Sadness in blue and Anger in red' },
    },
    {
      type: 'balls',
      image: { src: fourBalls, alt: 'Render of the four balls on a yellow backdrop: green Anxiety, red Anger, blue Sadness and magenta Zen' },
      balls,
    },
    {
      type: 'image',
      bleed: true,
      image: {
        src: prototypes,
        alt: 'The first silicone prototypes, green, purple, red and yellow, each resting on a black display hand',
        caption: 'The first prototype set: Anxiety, Zen, Anger and Sadness, cast in silicone.',
      },
    },
    { type: 'slots', layout: 'single', slots: [{ label: 'Exploded view', note: 'Interactive CAD model', ratio: '16 / 9' }] },

    { type: 'section', id: 'next-steps', label: 'Next steps', title: 'What’s missing? Expansion and next steps' },
    {
      type: 'cards',
      columns: 3,
      items: [
        {
          kicker: '1',
          title: 'Literature review',
          text: 'Perform a deeper dive into existing research on kinesthetic learning, SEL toys for children with ASC, and effective socialization strategies.',
        },
        {
          kicker: '2',
          title: 'Feature expansion',
          text: 'Add more robust and research-backed functionalities and characteristics. This could be color, texture, materiality, or bounce.',
        },
        {
          kicker: '3',
          title: 'Primary validation',
          text: 'Create and distribute updated prototypes to local professionals and autism practitioners. Conduct research on real-world efficacy to iterate and validate.',
        },
      ],
    },
  ],
};
