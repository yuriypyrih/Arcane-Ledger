import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type UIEvent } from "react";
import { Link } from "react-router-dom";
import { homeNews } from "./homeNews";
import styles from "./NewsCarousel.module.css";

function NewsCarousel() {
  const [index, setIndex] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);

  function showStory(position: number, behavior: ScrollBehavior = "auto") {
    const track = trackRef.current;
    const story = track?.children[position];
    if (!track || !(story instanceof HTMLElement)) return;

    track.scrollTo({
      left: story.offsetLeft + (story.offsetWidth - track.clientWidth) / 2,
      behavior
    });
  }

  function handleScroll({ currentTarget: track }: UIEvent<HTMLDivElement>) {
    const center = track.scrollLeft + track.clientWidth / 2;
    const position = Array.from(track.children).findIndex(
      (story) => story instanceof HTMLElement && story.offsetLeft + story.offsetWidth >= center
    );
    if (position === index || position < 0) return;

    // Keep keyboard focus in the carousel as the active slide changes.
    if (track.contains(document.activeElement)) track.focus({ preventScroll: true });
    setIndex(position);
  }

  return (
    <section
      className={styles.carousel}
      aria-label="App news"
      aria-roledescription="carousel"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        showStory(index + (event.key === "ArrowLeft" ? -1 : 1));
      }}
    >
      <div
        ref={trackRef}
        className={styles.track}
        data-at-edge={index === 0 || index === homeNews.length - 1}
        onScroll={handleScroll}
        tabIndex={-1}
        aria-keyshortcuts="ArrowLeft ArrowRight"
      >
        {homeNews.map((story, position) => {
          const active = position === index;
          const previous = position < index;
          const Chevron = previous ? ChevronLeft : ChevronRight;
          const external = story.href.startsWith("https://");
          const Arrow = external ? ArrowUpRight : ArrowRight;

          return (
            <div key={story.href} className={styles.story} data-tone={story.tone}>
              {story.image && (
                <img
                  className={styles.image}
                  src={story.image}
                  alt=""
                  draggable={false}
                  onError={(event) => {
                    event.currentTarget.hidden = true;
                  }}
                />
              )}
              <div
                className={styles.copy}
                role="group"
                aria-roledescription="slide"
                aria-label={`${position + 1} of ${homeNews.length}`}
                aria-hidden={!active}
              >
                <h3 className={styles.title}>{story.title}</h3>
                <p className={styles.description}>{story.description}</p>
                {story.comingSoon ? (
                  <button type="button" className={styles.action} disabled>
                    Coming Soon
                  </button>
                ) : (
                  <Link
                    className={styles.action}
                    to={story.href}
                    target={external ? "_blank" : undefined}
                    rel={external ? "noopener noreferrer" : undefined}
                    tabIndex={active ? 0 : -1}
                  >
                    {story.action}
                    <Arrow size={15} aria-hidden="true" />
                  </Link>
                )}
                {active && homeNews.length > 1 && (
                  <div className={styles.indicators} aria-hidden="true">
                    {homeNews.map(({ href }, step) => (
                      <span key={href} className={styles.indicator} data-active={step === index} />
                    ))}
                  </div>
                )}
              </div>
              {Math.abs(position - index) === 1 && (
                <button
                  type="button"
                  className={styles.preview}
                  data-side={previous ? "left" : "right"}
                  aria-label={`${previous ? "Previous" : "Next"} news item, ${story.title}`}
                  onClick={() => showStory(position)}
                >
                  <Chevron aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {homeNews.length > 1 && (
        <div className={styles.progress} aria-hidden="true">
          <div
            key={index}
            className={styles.progressFill}
            onAnimationEnd={() => {
              const next = (index + 1) % homeNews.length;
              showStory(next, next === 0 ? "instant" : "auto");
            }}
          />
        </div>
      )}
      <span className={styles.announcement} aria-live="polite" aria-atomic="true">
        {homeNews[index].title}
      </span>
    </section>
  );
}

export default NewsCarousel;
