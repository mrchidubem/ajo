export const Brand = ({ light }: { light?: boolean }) => (
  <span className={`display text-[26px] tracking-[-0.05em] ${light ? "text-white" : ""}`}>
    ajo<span className="text-hot">.</span>
  </span>
);
