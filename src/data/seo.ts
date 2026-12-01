// ============================================================
//  Search engine and social-sharing text for each page
// ============================================================
//  description: the summary Google shows under the page title
//               (aim for 120–155 characters).
//  A page not listed here uses the default description below.
// ============================================================

export const siteUrl = 'https://www.clamcentral.com';

export const defaultDescription =
  'Free Children’s Ministry resources from CLAMcentral: Bible Learning Activities, object lessons, Sunday School curriculum and more.';

export const descriptions: Record<string, string> = {
  '/': 'Packs of free Bible Learning Activities to spark up the Sunday School curriculum you already use. Any lesson, any Sunday, from CLAMcentral.',
  '/3-steps-to-lifelong-discipleship-2/': 'Three steps to lifelong discipleship: understand God’s vision, build a Sunday School that serves it, and draw in more kids and families.',
  '/about/': 'Meet CLAMcentral Ministries and founder Tom Finley, children’s pastor and author, providing resources for people who disciple kids.',
  '/bible-basis/': 'CLAMcentral’s statement of faith: the Nicene Creed, and the Bible as God’s eternal truth written down for all.',
  '/bible-boilers/': 'Bible Boilers: free Bible learning activities you adapt to fit any Bible lesson. Great to keep handy in the Sunday School classroom.',
  '/bible-learning-activities/': 'Download free Bible Learning Activity Packs, videos and CLAMbake New Testament lessons. Every item has a download link.',
  '/bible-packs-list-of-topics/': 'Find the right Bible Learning Activities Pack for your next Sunday School lesson in this A–Z list of Bible topics and stories.',
  '/bible-wars-2/': 'Bible Wars: a free team game that teaches kids to search the Bible. A great way to finish any Upper Elementary Sunday School lesson.',
  '/clamazine-take-home-paper/': 'CLAMazine: a free weekly take-home paper for Upper Elementary kids, with comic stories and puzzles based on each Old Testament lesson.',
  '/clambake-new-testament/': 'Download free CLAMbake New Testament Sunday School lessons for four age levels, Preschool through Upper Elementary.',
  '/clambake-old-testament/': 'Download all 50 free CLAMbake Old Testament Sunday School lessons for four age levels, plus Christmas and Easter lessons.',
  '/clambake-sample-lessons/': 'Try five free weeks of CLAMbake, a two-year through-the-Bible Sunday School curriculum for Preschool through Upper Elementary.',
  '/donate/': 'Support CLAMcentral Ministries with a one-time gift or monthly support, and help keep these Children’s Ministry resources free.',
  '/family-bible-fun/': 'Family Bible Fun: thirty classic Bible stories with activity pages for parents and kids to enjoy together at home.',
  '/family-time-preschool-take-home-pages/': 'Free Family Time take-home pages for preschoolers: one hundred Bible stories from the Old Testament through the New.',
  '/kids-party-events-program/': 'KIDS PARTY: a free three-year program of midweek games and Bible story events that draws Upper Elementary kids and families to church.',
  '/kids-party-one-shot/': 'Kids Party One-Shot: a free 90-minute games and Bible story event for Upper Elementary kids, a great way to welcome new families.',
  '/kids-party-watchables/': 'Kids Party Watchables: free Windows crowd games for a wall screen, played in teams with the leader fully in control.',
  '/links/': 'Download free object lesson plans and PDFs from The Object Lessons Channel, or sign up to get each new link by email.',
  '/newsletter/': 'Sign up for the free monthly CLAMcentral newsletter and be the first to hear about new Children’s Ministry resources.',
  '/object-lessons/': 'Free object lesson videos with lesson plans and activity pages from The Object Lessons Channel on YouTube.',
  '/privacy/': 'How CLAMcentral handles your information: what we collect when you sign up or donate, how we use it, and your choices.',
  '/roadmap-2/': 'What’s new and what’s coming at CLAMcentral, including the Bible Learning Activities Packs and the move to a faster website.',
  '/sign-up/': 'Welcome to CLAMcentral! Sign up for the free newsletter and keep up with Sunday School ideas and new Kids Ministry resources.',
  '/skeeter-and-skizz-3/': 'Skeeter and Skizz: free sack puppet Bible stories for little ones, told by two adorable dogs. Fifty stories for Preschool Sunday School.',
  '/sunday-school-ideas/': 'A growing list of free Sunday School ideas, strategies and resources from Tom Finley for people who serve God by working with kids.',
  '/sunday-school-newsletter/': 'Get three free Bible learning activities a week by email: games, coloring pages and crafts, each matched to a classic Bible story.',
  '/support/': 'Contact CLAMcentral with questions, support requests or suggestions about our free Children’s Ministry resources.',
  '/terms/': 'The terms for using CLAMcentral’s free resources, email sign-ups and donations. Use them freely in your ministry; please don’t resell them.',
  '/testimonials/': 'What children’s ministry leaders, teachers and pastors say about Tom Finley and CLAMcentral’s Sunday School resources.',
  '/the-adventures-of-daniel/': 'The Adventures of Daniel: a free nine-week Sunday School course in four age levels, with Watchables games and the CLAMazine.',
  '/the-kids-ministry-toolbox/': 'Download the free Kids Ministry Toolbox: forty-plus pages on vision, discipleship and building a strong Children’s Ministry.',
  '/windows-watchables/': 'CLAMbake Watchables: free Windows educational games for Sunday School, played on a big screen with the teacher in control.',
  '/your-16-iphone-object-lessons/': 'Get 16 free object lessons using just your phone, iPhone or Android, with simple lesson plans and student activity pages.',
};

// Thank-you pages and the 3-Steps download page: kept out of Google and the sitemap.
export const noIndex = new Set([
  '/3-steps-access/',
  '/3-steps-confirmation/',
  '/confirmation/',
  '/iphone-object-lessons-confirmation/',
  '/toolbox-confirmation/',
  '/weekly-links-confirmation/',
]);
