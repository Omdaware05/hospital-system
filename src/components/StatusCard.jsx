function StatusCard({ title, value, color }) {
  return (
    <div className="bg-white shadow-lg rounded-xl p-6 text-center">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className={`text-3xl font-bold mt-4 ${color}`}>
        {value}
      </p>
    </div>
  );
}

export default StatusCard;