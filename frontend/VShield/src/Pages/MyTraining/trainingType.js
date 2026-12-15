// Training Type in the My Training tables: Allocated Training (given by a
// campaign or announcement, Mandatory) or Course (started from My Space,
// Non-Mandatory).
export const TRAINING_TYPE = {
  ALLOCATED: { label: "Allocated Training", pill: "Mandatory" },
  COURSE: { label: "Course", pill: "Non-Mandatory" },
};

export const trainingTypeOf = (training) =>
  TRAINING_TYPE[training?.trainingType] || TRAINING_TYPE.ALLOCATED;
