export interface FaqItem {
  id: string;
  q: string;
  a: string;
  category?: 'general' | 'features' | 'billing' | 'sharing';
}

export const FAQS_DATA: FaqItem[] = [
  {
    id: 'faq-1',
    category: 'general',
    q: 'How does the PDF-to-flipbook conversion process work?',
    a: 'Simply upload your PDF file. Our engine parses the vector document layout, extracts text for in-book search, generates Retina-grade 2x canvas pages, and creates a realistic 3D animated flipbook in seconds with zero manual coding.'
  },
  {
    id: 'faq-2',
    category: 'features',
    q: 'Can I remove the Flipverse watermark and add my company logo?',
    a: 'Yes! On the Standard plan and higher, you can remove the Flipverse badge, upload your corporate logo, link it to your website, and customize the background colors and viewer toolbar.'
  },
  {
    id: 'faq-3',
    category: 'sharing',
    q: 'Do readers need to download an app to view the flipbook?',
    a: 'No app or plugin is ever required. Publications open instantly in any web browser on iOS, Android, macOS, and Windows with fluid touch-swipe gestures and responsive dual- or single-page layouts.'
  },
  {
    id: 'faq-4',
    category: 'sharing',
    q: 'How do I embed my flipbook onto my website or Shopify store?',
    a: 'Click "Share & Embed" in your dashboard to generate an iframe code snippet. Paste the code into WordPress, Shopify, Wix, Squarespace, Webflow, or custom HTML sites for a responsive embed.'
  },
  {
    id: 'faq-5',
    category: 'features',
    q: 'Can I protect sensitive publications with a password?',
    a: 'Yes. In the Customization Studio Privacy tab, you can set a custom access passcode. Readers must enter the password to view pages, and you can also disable the download and print buttons.'
  },
  {
    id: 'faq-6',
    category: 'features',
    q: 'Can I add interactive videos, links, and audio directly onto pages?',
    a: 'Yes. With the Hotspot Studio, you can visually drag and drop clickable web links, page jump triggers, popup YouTube/Vimeo video modals, and audio narrations directly onto any page coordinates.'
  }
];
