/** Ready-made tasks that a person adds with one tap. The app translates the names. */
export const READY = {
  home: ['Meal prep', 'Cooking', 'Cleaning', 'Groceries', 'Laundry', 'Wash the dishes', 'Take out the rubbish', 'Water the plants', 'Fuel the car', 'Car service', 'Clean the car'],
  personal: ['Time for yourself', 'Sit calmly', 'Yoga', 'Walk or exercise', 'Drink 10 glasses of water', 'Eat a healthy meal', 'Personal emails', 'Make an appointment', 'Call someone you love'],
  work: ['Work emails', 'Meetings', 'Follow-up calls', 'Plan the work day', 'Finish one important thing', 'Fill in my timesheet', 'Tidy my desk'],
} as const;
export type ReadyArea = keyof typeof READY;
