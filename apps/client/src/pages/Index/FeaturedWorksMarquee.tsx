import { ArrowUpRight, Star } from 'lucide-react';
import { SERVICE_CATEGORIES } from '../../domain/service-categories';

type FeaturedWork = { id: string; title: string; category: string; description: string; imageUrl: string; workUrl: string | null };

export default function FeaturedWorksMarquee({ works, light, muted, card }: {
  works: FeaturedWork[]; light: boolean; muted: string; card: string;
}) {
  if (!works.length) return <div className={`rounded-2xl border border-dashed p-8 text-center sm:p-12 ${light ? 'border-base-content/20' : 'border-white/15'}`}><p className="mt-1 font-serif text-2xl">New work is on the way.</p><p className={`mt-2 text-sm ${muted}`}>The JaynStan team will feature selected work here.</p></div>;

  const sequences = works.length > 1 ? [0, 1] : [0];
  return <div className="relative left-1/2 w-screen -translate-x-1/2">
    <div role="region" aria-label="Featured works" tabIndex={0} className={`featured-works-viewport group relative ${light ? 'from-base-100' : 'from-[#0d0e0b]'}`}>
      <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r ${light ? 'from-base-100' : 'from-[#0d0e0b]'} to-transparent sm:w-12`}/>
      <div className={`featured-works-track flex w-max ${works.length > 1 ? 'featured-works-animate' : ''}`} style={works.length > 1 ? { animationDuration: `${Math.max(works.length * 5, 20)}s` } : undefined}>
        {sequences.map((sequence) => <div key={sequence} aria-hidden={sequence === 1} className="featured-works-sequence flex shrink-0 gap-4 px-5 pb-4 sm:px-8 lg:px-12">
          {works.map((work) => {
            const category = SERVICE_CATEGORIES.find((item) => item.id === work.category);
            return <article key={work.id} className={`group/card w-[80vw] shrink-0 overflow-hidden rounded-2xl border sm:w-[44vw] lg:w-[24vw] ${card}`}>
              <div className="relative aspect-[2/1] overflow-hidden"><img src={work.imageUrl} alt={work.title} className="h-full w-full object-cover transition duration-700 group-hover/card:scale-105"/><span className="absolute left-3 top-3 rounded-full border border-white/20 bg-black/65 px-3 py-1.5 font-mono text-[9px] uppercase tracking-wider text-white backdrop-blur">{category?.name ?? work.category}</span><span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#e6c34f] px-2.5 py-1.5 text-[9px] font-bold uppercase text-[#17170f]"><Star size={11} fill="currentColor"/>Featured</span></div>
              <div className="p-4"><h3 className="truncate font-serif text-xl">{work.title}</h3><p className={`mt-1.5 line-clamp-2 min-h-10 text-xs leading-5 ${muted}`}>{work.description}</p>{work.workUrl && <a href={work.workUrl} target="_blank" rel="noreferrer" tabIndex={sequence === 1 ? -1 : undefined} className="mt-3 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#a88417]">View work <ArrowUpRight size={13}/></a>}</div>
            </article>;
          })}
        </div>)}
      </div>
      <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l ${light ? 'from-base-100' : 'from-[#0d0e0b]'} to-transparent sm:w-12`}/>
    </div>
    {works.length > 1 && <p className={`mt-2 text-center text-[10px] ${muted}`}>Hover or focus to pause</p>}
  </div>;
}