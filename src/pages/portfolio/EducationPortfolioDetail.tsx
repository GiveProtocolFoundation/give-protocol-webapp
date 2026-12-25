import React from "react";
import { CharityCard } from "@/components/charity/CharityCard";
import { GivingOptionsCard } from "@/components/web3/donation/GivingButtons";
import { ImpactCalculator } from "@/components/impact/ImpactCalculator";
import { ScrollReveal } from "@/components/ui/ScrollReveal";
import { FloatingSocialSidebar } from "@/components/social/FloatingSocialSidebar";

const PORTFOLIO = {
  id: "3",
  name: "Education Impact Fund",
  description:
    "Advancing educational opportunities and access to quality learning worldwide through innovative programs and initiatives.",
  category: "Education",
  image:
    "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=800",
};

const CHARITIES = [
  {
    id: "11",
    name: "Global Education Access",
    description: "Providing education opportunities in underserved communities",
    category: "Education",
    image:
      "https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=800",
    verified: true,
    country: "United States",
    causes: [],
  },
  {
    id: "12",
    name: "Digital Learning Initiative",
    description: "Bridging the digital divide in education through technology",
    category: "Education",
    image:
      "https://images.unsplash.com/photo-1584697964358-3e14ca57658b?auto=format&fit=crop&w=800",
    verified: true,
    country: "Rwanda",
    causes: [],
  },
  {
    id: "13",
    name: "Teachers Without Borders",
    description: "Supporting educator development in remote regions",
    category: "Education",
    image:
      "https://images.unsplash.com/photo-1577896851231-70ef18881754?auto=format&fit=crop&w=800",
    verified: true,
    country: "Global",
    causes: [],
  },
  {
    id: "14",
    name: "Girls Education Fund",
    description: "Promoting equal access to education for girls worldwide",
    category: "Education",
    image:
      "https://images.unsplash.com/photo-1516627145497-ae6968895b74?auto=format&fit=crop&w=800",
    verified: true,
    country: "India",
    causes: [],
  },
  {
    id: "15",
    name: "STEM Education Alliance",
    description:
      "Advancing science and technology education in developing nations",
    category: "Education",
    image:
      "https://images.unsplash.com/photo-1503676260728-1c00da094a0b?auto=format&fit=crop&w=800",
    verified: true,
    country: "Multiple",
    causes: [],
  },
];

/** Detail page for the Education Impact Fund portfolio */
const EducationPortfolioDetail: React.FC = () => {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <ScrollReveal
        direction="up"
        className="relative min-h-[16rem] flex flex-col justify-end rounded-xl overflow-hidden mb-6 bg-slate-900"
      >
        <img
          src={PORTFOLIO.image}
          alt={PORTFOLIO.name}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/25"
        />
        <div className="relative z-10 flex flex-col justify-end p-5 sm:p-6 text-white">
          <h1 className="text-2xl sm:text-3xl font-bold mb-2 leading-tight break-words">
            {PORTFOLIO.name}
          </h1>
          <p className="text-sm sm:text-lg text-white/90">
            {PORTFOLIO.description}
          </p>
        </div>
      </ScrollReveal>

      <ScrollReveal
        direction="up"
        delay={100}
        className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8"
      >
        <ImpactCalculator fundId={PORTFOLIO.id} fundName={PORTFOLIO.name} />
        <GivingOptionsCard
          charityName={PORTFOLIO.name}
          charityAddress={PORTFOLIO.id}
        />
      </ScrollReveal>

      <ScrollReveal direction="up" delay={200}>
        <h2 className="text-2xl font-bold text-gray-900 mb-6">
          Supported Education Organizations
        </h2>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {CHARITIES.map((charity) => (
            <CharityCard key={charity.id} charity={charity} />
          ))}
        </div>
      </ScrollReveal>

      <FloatingSocialSidebar title={PORTFOLIO.name} />
    </div>
  );
};

export default EducationPortfolioDetail;
