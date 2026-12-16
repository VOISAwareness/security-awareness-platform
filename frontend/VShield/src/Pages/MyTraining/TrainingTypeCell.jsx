import { trainingTypeOf } from "./trainingType";

// The Training Type cell: the type, then its Mandatory / Non-Mandatory pill.
const TrainingTypeCell = ({ training }) => {
  const type = trainingTypeOf(training);
  const key = training?.trainingType === "COURSE" ? "course" : "allocated";
  return (
    <span className="training-type-cell" data-training-type={key}>
      <strong>{type.label}</strong>
      <span className={`training-type-pill ${key}`}>{type.pill}</span>
    </span>
  );
};

export default TrainingTypeCell;
