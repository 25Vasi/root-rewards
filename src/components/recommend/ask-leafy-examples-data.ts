/** Concrete starter questions — chips fill the Ask Leafy textarea on click. */

export type AskLeafyExample = {
  id: string;
  label: string;
  hint: string;
  query: string;
  budget: number;
  icon: "eco" | "local" | "materials" | "care";
};

export const ASK_LEAFY_EXAMPLES: AskLeafyExample[] = [
  {
    id: "eco",
    label: "Eco alternatives",
    hint: "Reusable swaps for everyday plastic",
    query:
      "What are reusable alternatives to plastic cling film and sandwich bags under £40?",
    budget: 40,
    icon: "eco",
  },
  {
    id: "local",
    label: "Local options",
    hint: "Eco essentials you can pick up nearby",
    query:
      "Which eco cleaning and refill essentials can I buy locally under £50?",
    budget: 50,
    icon: "local",
  },
  {
    id: "materials",
    label: "Materials",
    hint: "Natural, durable, easy to care for",
    query:
      "Show me natural wood or cotton homewares that are durable and easy to care for under £45",
    budget: 45,
    icon: "materials",
  },
  {
    id: "care",
    label: "Care tips",
    hint: "Gentle self-care with low-waste packaging",
    query:
      "Suggest a gentle self-care gift set under £35 with low-waste packaging",
    budget: 35,
    icon: "care",
  },
];
