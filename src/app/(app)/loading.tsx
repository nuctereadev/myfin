export default function AppLoading() {
  return (
    <div className="sk-page" aria-busy="true" aria-label="در حال بارگذاری">
      <div className="sk" style={{ height: 30, width: 220 }} />
      <div className="sk" style={{ height: 150, borderRadius: 26 }} />
      <div className="cards">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="sk" style={{ height: 120 }} />
        ))}
      </div>
      <div className="charts">
        <div className="sk" style={{ height: 320 }} />
        <div className="sk" style={{ height: 320 }} />
      </div>
    </div>
  );
}
