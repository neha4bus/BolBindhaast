export const TOPICS = [
  'Tell me about yourself.',
  'Explain a decision you made this week.',
  'What does your job involve? Tell a ten-year-old.',
  'Disagree with something your team believes.',
  'Describe a problem and what you would do first.',
  'What should a visitor to Maharashtra not miss?',
  'Tell the story of something that went wrong.',
  'What is one rule you would remove from every office?',
  'Which piece of advice did you ignore, and were you right?',
  'If you had one extra hour every day, how would you use it?',
  'Is it better to be early or to be perfect?',
  'What did you believe at twenty that you no longer believe?',
  'Which festival would you explain to someone from another planet?',
  'What makes a meeting worth attending?',
  'Should children learn to cook at school?',
  'Describe a teacher who changed how you think.',
  'What is the kindest thing a stranger has done for you?',
  'Is technology making us better listeners or worse?',
  'What would you put in a museum about your family?',
  'When is it right to say no?',
  'What skill should everyone learn before they turn thirty?',
  'Convince me to visit your favourite place.',
  'What is something small that makes your day better?',
  'Would you rather lead a team or be its best expert?',
  'What did your first job teach you?',
  'Is failure really the best teacher?',
  'Which everyday object could you not live without?',
  'How do you start again after a bad day?',
  'What is one tradition worth keeping, and one worth changing?',
  'If your life had a headline today, what would it say?',
];

// Seconds at which each light comes on, and when recording stops by itself.
export const LENGTHS = {
  full: { green: 60, yellow: 90, red: 120, stop: 150, lateAfter: 15, aim: '1 to 2 minutes' },
  warmup: { green: 20, yellow: 25, red: 30, stop: 40, lateAfter: 6, aim: '20 to 30 seconds' },
};

export function light(seconds, length) {
  return seconds >= length.red ? 'red' : seconds >= length.yellow ? 'yellow' : seconds >= length.green ? 'green' : 'none';
}
