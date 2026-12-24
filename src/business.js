'use strict';

// The business this front desk works for. This is real configuration, not
// sample data: BERWAQA Gaming Development Services - L.L.C, Dubai.
// To run the same agent for another business, replace this profile.

const business = {
  name: 'BERWAQA',
  legalName: 'BERWAQA Gaming Development Services - L.L.C',
  tagline: 'Game development, AI agents and interactive experiences, built in Dubai.',
  city: 'Dubai, United Arab Emirates',
  timezone: 'Asia/Dubai',
  hours: 'Sunday to Thursday, 9:00 AM to 6:00 PM Gulf Time. The voice desk answers 24/7.',
  email: 'hello@berwaqa.com',
  website: 'berwaqa.com',

  greeting:
    'Hello, and thank you for calling BERWAQA. I am the studio\'s virtual front desk. ' +
    'I can book you a discovery call with the team, take a message, tell you about our services, ' +
    'or connect you with a person. How can I help you today?',

  services: [
    {
      id: 'game-development',
      label: 'full game development',
      keywords: ['game development', 'build a game', 'make a game', 'game studio', 'develop a game'],
      blurb: 'End-to-end game development for mobile, PC and console, from concept and prototyping to launch and live operations.',
    },
    {
      id: 'mobile-games',
      label: 'mobile game development',
      keywords: ['mobile game', 'ios game', 'android game', 'hyper casual', 'hyper-casual'],
      blurb: 'Mobile games for iOS and Android, including hyper-casual prototypes and full production titles.',
    },
    {
      id: 'ai-agents',
      label: 'AI agents and automation',
      keywords: ['ai agent', 'ai agents', 'automation', 'chatbot', 'voice agent', 'artificial intelligence'],
      blurb: 'Custom AI agents for operations, support and sales workflows, including voice agents like this one.',
    },
    {
      id: 'ar-vr',
      label: 'AR and VR experiences',
      keywords: ['ar', 'vr', 'augmented reality', 'virtual reality', 'xr', 'metaverse'],
      blurb: 'Augmented and virtual reality experiences for brands, training and entertainment.',
    },
    {
      id: 'porting',
      label: 'game porting and co-development',
      keywords: ['porting', 'port', 'co-development', 'co development', 'outsourcing', 'support studio'],
      blurb: 'Porting titles between platforms and co-development support for studios that need extra hands.',
    },
  ],

  faqs: [
    {
      keywords: ['price', 'pricing', 'cost', 'quote', 'budget', 'how much'],
      answer:
        'Pricing depends on the scope, so the team quotes per project after a short discovery call. ' +
        'Most engagements start with a fixed-price prototype or discovery phase, so you know exactly what you are paying for before full production.',
    },
    {
      keywords: ['how long', 'timeline', 'duration', 'deadline', 'when can'],
      answer:
        'A playable prototype usually takes two to four weeks. Full production timelines depend on the scope we agree in the discovery call.',
    },
    {
      keywords: ['where', 'located', 'location', 'dubai', 'address'],
      answer: 'BERWAQA is based in Dubai, in the United Arab Emirates, and works with clients worldwide.',
    },
    {
      keywords: ['hours', 'open', 'working hours', 'when are you'],
      answer: 'The studio works Sunday to Thursday, 9 AM to 6 PM Gulf Time. This voice desk answers around the clock.',
    },
    {
      keywords: ['nda', 'confidential', 'idea safe'],
      answer: 'Yes, the studio signs NDAs before any detailed project discussion. Your idea stays yours.',
    },
  ],

  // Bookable discovery-call slots, expressed in business-local time.
  booking: {
    slotMinutes: 30,
    daysAhead: 14,
    startHour: 9,
    endHour: 17, // last slot starts at 17:00, ends 17:30
    workdays: [0, 1, 2, 3, 4], // JS getDay(): Sunday=0 .. Thursday=4
  },

  team: [
    { name: 'the partnerships team', handles: ['new project', 'quote', 'partnership'] },
    { name: 'the production team', handles: ['existing project', 'status', 'delivery'] },
    { name: 'Mohamed, the managing partner', handles: ['escalation', 'urgent'] },
  ],
};

module.exports = business;
