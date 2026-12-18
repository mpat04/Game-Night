/** Secret words by category. Plain, everyday things everyone at the table will know. */
export const CATEGORIES = {
  food: {
    label: "Food",
    words: [
      "Pizza", "Sushi", "Taco", "Pancake", "Burger", "Spaghetti", "Popcorn", "Donut", "Ice cream", "Sandwich",
      "Salad", "Soup", "Cheese", "Chocolate", "Banana", "Watermelon", "Pineapple", "Strawberry", "Avocado", "Bacon",
      "Omelette", "Cupcake", "Pretzel", "Noodles", "Burrito", "Waffle", "Hot dog", "French fries", "Cereal", "Popsicle",
      "Lemon", "Carrot", "Mushroom", "Peanut butter", "Dumpling", "Steak", "Curry", "Cookie", "Toast", "Honey",
    ],
  },
  animals: {
    label: "Animals",
    words: [
      "Penguin", "Giraffe", "Elephant", "Kangaroo", "Octopus", "Shark", "Dolphin", "Owl", "Lion", "Tiger",
      "Zebra", "Panda", "Koala", "Snake", "Frog", "Turtle", "Rabbit", "Horse", "Cow", "Pig",
      "Monkey", "Bat", "Crab", "Jellyfish", "Parrot", "Flamingo", "Camel", "Hedgehog", "Squirrel", "Wolf",
      "Bee", "Butterfly", "Spider", "Crocodile", "Polar bear", "Sloth", "Peacock", "Goldfish", "Whale", "Chicken",
    ],
  },
  places: {
    label: "Places",
    words: [
      "Beach", "Airport", "Library", "Hospital", "Zoo", "Museum", "Movie theater", "Gym", "Supermarket", "School",
      "Restaurant", "Camping site", "Ski resort", "Farm", "Castle", "Desert", "Jungle", "Space station", "Submarine", "Train station",
      "Amusement park", "Bakery", "Bowling alley", "Casino", "Circus", "Dentist", "Hotel", "Island", "Lighthouse", "Mall",
      "Pirate ship", "Police station", "Stadium", "Volcano", "Wedding", "Aquarium", "Bank", "Car wash", "Church", "Office",
    ],
  },
  things: {
    label: "Things",
    words: [
      "Umbrella", "Toothbrush", "Guitar", "Laptop", "Pillow", "Mirror", "Candle", "Backpack", "Scissors", "Ladder",
      "Clock", "Camera", "Balloon", "Headphones", "Sunglasses", "Wallet", "Key", "Kite", "Hammer", "Lamp",
      "Bicycle", "Skateboard", "Remote control", "Blanket", "Microwave", "Toaster", "Fridge", "Map", "Telescope", "Trophy",
      "Paintbrush", "Piano", "Suitcase", "Teddy bear", "Tent", "Vacuum", "Whistle", "Crown", "Dice", "Envelope",
    ],
  },
  jobs: {
    label: "Jobs",
    words: [
      "Doctor", "Teacher", "Chef", "Firefighter", "Pilot", "Astronaut", "Farmer", "Dentist", "Lawyer", "Plumber",
      "Police officer", "Nurse", "Artist", "Magician", "Lifeguard", "Mail carrier", "Scientist", "Detective", "Barber", "Baker",
      "Clown", "DJ", "Electrician", "Gardener", "Judge", "Librarian", "Mechanic", "Photographer", "Pirate", "Waiter",
      "Zookeeper", "Builder", "Taxi driver", "Vet", "Cashier", "Coach", "Dancer", "Singer", "Soldier", "Spy",
    ],
  },
  activities: {
    label: "Activities",
    words: [
      "Swimming", "Soccer", "Basketball", "Tennis", "Golf", "Bowling", "Skiing", "Surfing", "Yoga", "Karate",
      "Fishing", "Camping", "Hiking", "Dancing", "Singing", "Painting", "Cooking", "Gardening", "Knitting", "Chess",
      "Karaoke", "Baseball", "Boxing", "Cycling", "Ice skating", "Running", "Rock climbing", "Video games", "Photography", "Baking",
      "Juggling", "Skydiving", "Snorkeling", "Volleyball", "Archery", "Puzzles", "Reading", "Shopping", "Sledding", "Bird watching",
    ],
  },
} as const;

export type CategoryId = keyof typeof CATEGORIES;
export const CATEGORY_IDS = Object.keys(CATEGORIES) as CategoryId[];
