export const Brand = ({ light }: { light?: boolean }) => (
  <span className={`display text-[21px] tracking-[-0.045em] ${light ? "text-white" : ""}`}>
    ajo<span className="text-hot">.</span>
  </span>
);
