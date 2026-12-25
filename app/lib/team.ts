// Who is behind WhiteDon. Add a teammate with one more line.
export type Member = { name: string; role: string; bio: string; github?: string; linkedin?: string };
export const TEAM: Member[] = [
  { name: "Mehmet Ali Şinik (Mali)", role: "Founder and developer", bio: "Computer engineering student at Çanakkale Onsekiz Mart University.", github: "https://github.com/mehmetali-edr", linkedin: "https://www.linkedin.com/in/mehmet-ali-%C5%9Finik-12b3a843a" },
];
export const initials = (name: string) => name.replace(/\(.*\)/, "").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 3);
