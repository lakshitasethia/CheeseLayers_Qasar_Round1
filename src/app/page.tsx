import Image from "next/image";
import Link from "next/link";
import { Logo, LogoImage } from "@/components/brand";
import { BadgeCheck, Building, Play, Scale, UserCheck } from "@/components/icons";
import LandingMotion from "@/components/landing-motion";
import VoicesShowcase from "@/components/landing-voices";
import { PHOTOS, sized } from "@/components/photos";
import s from "./landing.module.css";
import t from "./landing-tour.module.css";

const NAV = [
  { href: "#platform", label: "Platform" },
  { href: "#students", label: "For students" },
  { href: "#officers", label: "For officers" },
  { href: "#voices", label: "Recruiters" },
];

const PILLARS = [
  { icon: BadgeCheck, title: "Verified, not claimed", text: "A skill shows as Verified only after the student passes its quiz." },
  { icon: Scale, title: "Rules with reasons", text: "Every eligibility decision names the rule version and the failed check." },
  { icon: UserCheck, title: "People decide", text: "Agents propose. A T&P officer approves anything that affects a student." },
  { icon: Building, title: "One college, one vault", text: "Each college's data stays separate, enforced in the database." },
];

// The four parts of the platform, each shown with a card from the student app. The cards are 2x captures of the
// preview build (NEXT_PUBLIC_PREVIEW=1), so every name and number in them is sample data; only the page backdrop
// behind each card was left out of the capture.
const PROGRAMS = [
  {
    title: "Skill profile",
    text: "Fills itself from GitHub, LeetCode, Codeforces and certificates. Resumes are generated from it.",
    shot: { src: "/landing/card-skill-profile.png", w: 670, h: 938, alt: "The student's skill profile card: 6 skills verified by evidence, 3 claimed and needing proof, 1 expired, with the recently verified skills and a note that the JavaScript proof expires on 13 Jan 2027" },
    caption: "Skill profile: what is verified, what still needs proof",
  },
  {
    title: "Gaps and learning paths",
    text: "Compares verified skills with a target role, then suggests tasks that create new proof.",
    shot: { src: "/landing/card-skill-gap.png", w: 1656, h: 1286, alt: "The gap for a Backend Developer role: a 35% match, with skills split into Proven, Unproven and Missing, each missing skill with a quiz" },
    caption: "Target companies: the gap for a Backend Developer role",
  },
  {
    title: "Drives and eligibility",
    text: "Versioned rules replace spreadsheets. Students see why they qualify, or which rule failed.",
    shot: { src: "/landing/card-drive-eligibility.png", w: 1656, h: 1088, alt: "Two drive cards: eligible for Frappe under rule v1, not eligible for ZS Associates because CGPA 7.4 is under 7.5 in rule v2, with a button to appeal" },
    caption: "Drives: the failed rule, named, with a way to appeal",
  },
  {
    title: "Trust and privacy",
    text: "Consent you can withdraw, fairness checks and a tamper-evident audit log.",
    shot: { src: "/landing/card-consent.png", w: 1216, h: 850, alt: "Companies that may see your profile: Jio Star, Frappe, ZS Associates and Nomura, each switched off until the student decides" },
    caption: "Privacy and consent: every company stays off until the student says yes",
  },
];
const SHOT_SIZES = "(min-width: 1240px) 640px, (min-width: 900px) 52vw, 90vw";

const STATS = [
  { count: "56.35", suffix: "%", label: "Graduate employability, India Skills Report 2026" },
  { count: "3", suffix: "", label: "Practice rounds in every mock drive" },
  { count: "0.8", suffix: "", label: "Four-fifths ratio that triggers a fairness review" },
  { count: "100", suffix: "%", label: "Agent actions written to the audit log" },
];

const GALLERY = [PHOTOS.coding, PHOTOS.interview, PHOTOS.friends, PHOTOS.exam];

const VOICES = [
  {
    quote: "SQL showed as Claimed. Two practice sets and a mini project later, it turned Verified, with the repo linked as proof.",
    who: "Student, CSE 2027",
  },
  {
    quote: "The agent drafted the shortlist. The fairness check flagged one group before I approved it, and my decision went into the log.",
    who: "T&P officer",
  },
  {
    quote: "I searched for Python and SQL, verified only. Every result told me why the student matched. No hidden score.",
    who: "Campus recruiter",
  },
];

const FOOT = [
  { title: "Platform", items: ["Skill profile", "Mock drive", "Learning paths", "Eligibility rules", "Drives and offers"] },
  { title: "Who it's for", items: ["Students", "T&P officers", "Recruiters", "University admins"] },
  { title: "Built to comply with", items: ["India DPDP Act 2023", "NAAC and NIRF reporting", "Four-fifths fairness test", "Human review of AI"] },
];

export default function Home() {
  const header = (
    <header className={s.header} data-header>
      <div className={`${s.container} ${s.headerInner}`}>
        <Logo />
        <nav aria-label="Main" className={s.nav}>
          {NAV.map((n) => (
            <a key={n.href} href={n.href}>
              {n.label}
            </a>
          ))}
        </nav>
        <div className={s.headerActions}>
          <Link href="/login" className={s.login}>
            Log in
          </Link>
          <Link href="/signup" className={`${s.btn} ${s.btnGold} ${s.btnSm}`}>
            Sign up
          </Link>
        </div>
      </div>
    </header>
  );

  return (
    <LandingMotion header={header} className={s.page}>
      <main>
        <section className={s.hero} aria-labelledby="hero-title" data-hero-section>
          <div className={s.heroMedia} data-hero-media>
            <Image
              data-hero-photo
              src={sized(PHOTOS.classroom.src, 2400)}
              alt={PHOTOS.classroom.alt}
              fill
              unoptimized
              loading="eager"
              fetchPriority="high"
              className={s.heroImg}
            />
          </div>
          <div className={s.heroShade} aria-hidden="true" />

          <div className={`${s.container} ${s.heroInner}`} data-hero>
            <div data-hero-copy>
              <h1 id="hero-title" className={s.heroTitle}>
                <span className={s.mask}><span data-hero-line>Skills you can prove.</span></span>
                <span className={s.mask}><span data-hero-line>Placements you can explain.</span></span>
              </h1>
              <p data-hero-fade className={s.heroText}>
                Placify turns repos, contests and certificates into a verified skill profile, then runs eligibility,
                drives and shortlists. A T&amp;P officer approves every decision that affects a student.
              </p>
              <div data-hero-fade className={s.heroActions}>
                <Link href="/signup" className={`${s.btn} ${s.btnGold}`}>
                  Create student account
                </Link>
                <a href="#platform" className={s.watch}>
                  <Play size={36} />
                  See how it works
                </a>
              </div>
            </div>
          </div>

          {/* What Placify stands for: a row along the foot of the photo, aligned with the headline. */}
          <div className={`${s.container} ${s.pillarsWrap}`} data-pillars>
            <ul className={s.pillars} aria-label="What Placify stands for">
              {PILLARS.map(({ icon: Icon, title, text }) => (
                <li key={title}>
                  <h2>
                    <Icon size={22} className={s.goldIcon} />
                    {title}
                  </h2>
                  <p>{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="platform" className={`${s.container} ${s.platform}`} aria-labelledby="platform-title">
          <div id="students" className={s.sectionHead} data-reveal>
            <div>
              <span className={s.rule} aria-hidden="true" />
              <h2 id="platform-title" className={s.h2}>
                Real proof.
                <br />
                Ready before the drive.
              </h2>
            </div>
            <div className={s.headSide}>
              <p>
                Students link what they have already built and practise with mock drives. Officers see which skills
                the batch is missing while there is still time to train.
              </p>
              <Link href="/signup" className={`${s.btn} ${s.btnNavy}`}>
                Build your skill profile
              </Link>
            </div>
          </div>

          {/* A tour of the four parts. Without script (or with reduced motion, or on narrow screens) each part is a
              row with its own screenshot. LandingMotion marks the tour data-live on wide screens: the row pictures
              give way to one stage, pinned beside the parts and switching screens as each part reaches the middle. */}
          <div className={t.tour} data-tour>
            <ul className={t.steps}>
              {PROGRAMS.map(({ title, text, shot, caption }) => (
                <li key={title} className={t.step} data-tour-step>
                  <div className={t.stepText}>
                    <span className={t.track} aria-hidden="true">
                      <span className={t.fill} data-tour-fill />
                    </span>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                  <figure className={t.stepShot}>
                    <div className={t.panel}>
                      <Image src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} sizes={SHOT_SIZES} className={t.shot} />
                    </div>
                    <figcaption>{caption}</figcaption>
                  </figure>
                </li>
              ))}
            </ul>
            <div className={t.stage} data-tour-stage>
              <div className={t.panel}>
                {PROGRAMS.map(({ title, shot }) => (
                  <div key={title} className={t.stageShot} data-tour-shot>
                    <Image src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} sizes={SHOT_SIZES} className={t.shot} />
                  </div>
                ))}
              </div>
              <div className={t.stageCaptions}>
                {PROGRAMS.map(({ title, caption }) => (
                  <p key={title} data-tour-caption>
                    {caption}
                  </p>
                ))}
              </div>
            </div>
          </div>
          <p className={t.note}>Screens from the student app, filled with sample data.</p>
        </section>

        {/* Each figure carries a small picture of what it counts. The first is the problem; the rest are the answer. */}
        <section className={s.container} aria-label="Key numbers">
          <ul className={s.bento} data-bento>
            {STATS.map((st, i) => (
              <li key={st.label} className={s.tile}>
                <div className={s.tileText}>
                  <strong data-count={st.count} data-suffix={st.suffix}>
                    {st.count}
                    {st.suffix}
                  </strong>
                  <span>{st.label}</span>
                </div>
                <StatPicture index={i} />
              </li>
            ))}
          </ul>
        </section>

        <section id="officers" className={`${s.container} ${s.community}`} aria-labelledby="community-title">
          <div className={s.gallery} data-gallery>
            {GALLERY.map((p) => (
              <figure key={p.src} className={s.frame} data-frame>
                <Image data-parallax src={sized(p.src, 900)} alt={p.alt} fill unoptimized className={s.frameImg} />
              </figure>
            ))}
          </div>
          <div className={s.communityCopy} data-reveal>
            <span className={s.rule} aria-hidden="true" />
            <h2 id="community-title" className={s.h2}>
              One placement season.
              <br />
              One shared calendar.
            </h2>
            <p>
              From the first commit to the final offer, students, officers and recruiters work from the same
              record. Drives don&apos;t clash, shortlists carry their reasons, and every approval is logged.
            </p>
            <Link href="/login" className={`${s.btn} ${s.btnGold}`}>
              Log in to your workspace
            </Link>
          </div>
        </section>

        <section id="voices" className={`${s.container} ${s.voices}`} aria-labelledby="voices-title">
          <div className={s.sectionHead} data-reveal>
            <div>
              <span className={s.rule} aria-hidden="true" />
              <h2 id="voices-title" className={s.h2}>
                How it feels to use
              </h2>
            </div>
            <p className={s.note}>Walkthroughs of the prototype&apos;s demo journeys, not customer testimonials.</p>
          </div>
          <div className={s.showcase} data-reveal>
            <VoicesShowcase voices={VOICES} />
          </div>
        </section>

        {/* Closing call: opens the navy footer as one large, left-set statement. */}
        <section className={s.closing} aria-labelledby="cta-title">
          <div className={`${s.container} ${s.closingInner}`}>
            <div className={s.closingHead} data-reveal>
              <LogoImage tone="light" />
              <h2 id="cta-title">
                <span>Placement season starts early.</span> <span>So should the proof.</span>
              </h2>
            </div>
            <div className={s.closingSide} data-reveal>
              <p>Students can sign up today. Officers and recruiters get access from their placement cell.</p>
              <Link href="/signup" className={`${s.btn} ${s.btnGold}`}>
                Create student account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <div className={`${s.container} ${s.footerGrid}`}>
          <div className={s.footBrand}>
            <Logo tone="light" />
            <p>
              Placement intelligence for college Training &amp; Placement cells. Verified skills, explainable rules
              and human-approved automation.
            </p>
          </div>
          {FOOT.map((col) => (
            <div key={col.title} className={s.footCol}>
              <h3>{col.title}</h3>
              <ul>
                {col.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))}
          <figure className={s.footPhoto}>
            <Image src={sized(PHOTOS.campus.src, 600)} alt={PHOTOS.campus.alt} fill unoptimized className={s.frameImg} />
          </figure>
        </div>
        <div className={`${s.container} ${s.footerBase}`}>
          <p>© 2026 Placify. Built for Quasar 5.0, EdTech track.</p>
          <p className={s.footLinks}>
            <Link href="/login">Log in</Link>
            <Link href="/signup">Sign up</Link>
          </p>
        </div>
      </footer>
    </LandingMotion>
  );
}

// Pictures for the four figures, drawn in CSS and animated by LandingMotion.
function StatPicture({ index }: { index: number }) {
  if (index === 0) {
    // 100 graduates, 56.35 of them employable: 56 full dots and one at 35%.
    return (
      <div className={s.dots} data-dots aria-hidden="true">
        {Array.from({ length: 100 }, (_, i) => (
          <i key={i} className={i < 56 ? s.dotOn : i === 56 ? s.dotPart : undefined} />
        ))}
      </div>
    );
  }
  if (index === 1) {
    return (
      <div className={s.rounds} data-rounds aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    );
  }
  if (index === 2) {
    return (
      <div className={s.meter} aria-hidden="true">
        <i className={s.meterFill} data-meter />
        <i className={s.meterLine} />
      </div>
    );
  }
  return (
    <div className={s.chain} data-chain aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}
