const defaultActivities = [
  { id: 'pottery', name: 'Pottery Studio', icon: '🏺', cost: 'From ₦8,000 each', location: 'Clay Corner Studio', time: 'Saturday · 11:00 AM' },
  { id: 'games', name: 'Board Game Café', icon: '🎲', cost: 'From ₦4,500 each', location: 'The Playtable Café', time: 'Saturday · 3:00 PM' },
  { id: 'trampoline', name: 'Trampoline Park', icon: '🤸', cost: 'From ₦6,000 each', location: 'Bounce Zone', time: 'Sunday · 1:00 PM' }
];

const savedActivities = JSON.parse(localStorage.getItem('weekend-whirl-activities') || 'null');
const activities = savedActivities || defaultActivities;
let votes = JSON.parse(localStorage.getItem('weekend-whirl-votes') || '[]');
const cardRoot = document.querySelector('#activityCards');
const rankRoot = document.querySelector('#rankingFields');
const summary = document.querySelector('#votesSummary');
const voteForm = document.querySelector('#voteForm');
const resultDialog = document.querySelector('#resultDialog');
const editDialog = document.querySelector('#editDialog');

function renderCards() {
  cardRoot.innerHTML = '';
  activities.forEach((activity) => {
    const card = document.querySelector('#activityTemplate').content.cloneNode(true);
    card.querySelector('.art-emoji').textContent = activity.icon;
    card.querySelector('h3').textContent = activity.name;
    card.querySelector('.details').innerHTML = `
      <div class="detail"><span>₦</span>${activity.cost}</div>
      <div class="detail"><span>⌖</span>${activity.location}</div>
      <div class="detail"><span>◷</span>${activity.time}</div>`;
    cardRoot.appendChild(card);
  });
}

function renderRanks() {
  rankRoot.innerHTML = [1, 2, 3].map((rank) => `
    <div class="rank-field">
      <label for="rank${rank}">${rank === 1 ? '1ST CHOICE' : rank === 2 ? '2ND CHOICE' : '3RD CHOICE'}</label>
      <select id="rank${rank}" name="rank${rank}">
        ${activities.map(a => `<option value="${a.id}">${a.name}</option>`).join('')}
      </select>
    </div>`).join('');
  document.querySelector('#rank1').value = activities[0].id;
  document.querySelector('#rank2').value = activities[1].id;
  document.querySelector('#rank3').value = activities[2].id;
}

function renderVotes() {
  if (!votes.length) { summary.textContent = 'No votes yet — be the first to rank the weekend!'; return; }
  const names = votes.map(v => v.name).join(', ');
  summary.innerHTML = `<strong>${votes.length}</strong> vote${votes.length === 1 ? '' : 's'} in: ${names}`;
}

function showResult(activity, description) {
  document.querySelector('#resultIcon').textContent = activity.icon;
  document.querySelector('#resultTitle').textContent = activity.name + '!';
  document.querySelector('#resultText').textContent = description;
  resultDialog.showModal();
}

voteForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = document.querySelector('#voterName').value.trim();
  const ranking = [1,2,3].map(rank => document.querySelector(`#rank${rank}`).value);
  if (new Set(ranking).size !== 3) { alert('Please choose a different activity for each rank.'); return; }
  votes = votes.filter(v => v.name.toLowerCase() !== name.toLowerCase());
  votes.push({ name, ranking });
  localStorage.setItem('weekend-whirl-votes', JSON.stringify(votes));
  voteForm.reset(); renderRanks(); renderVotes();
});

document.querySelector('#chooseWinner').addEventListener('click', () => {
  if (!votes.length) { alert('Add at least one ranking first, or use Surprise us!'); return; }
  const scores = Object.fromEntries(activities.map(a => [a.id, 0]));
  votes.forEach(v => v.ranking.forEach((id, index) => scores[id] += 3 - index));
  const topScore = Math.max(...Object.values(scores));
  const finalists = activities.filter(a => scores[a.id] === topScore);
  const winner = finalists[Math.floor(Math.random() * finalists.length)];
  const tie = finalists.length > 1;
  showResult(winner, tie ? `It was a tie, so we picked randomly from ${finalists.map(a => a.name).join(' and ')}. Let’s go!` : `It received the most points from ${votes.length} family vote${votes.length === 1 ? '' : 's'}. Let’s go!`);
});

document.querySelector('#randomPick').addEventListener('click', () => {
  const winner = activities[Math.floor(Math.random() * activities.length)];
  showResult(winner, 'The dice have spoken. This weekend is going to be great!');
});

document.querySelector('#editActivities').addEventListener('click', () => {
  const form = document.querySelector('#editForm');
  form.innerHTML = activities.map(a => `<section class="edit-activity"><h3>${a.icon} ${a.name}</h3><label>Cost<input data-id="${a.id}" data-field="cost" value="${a.cost}"></label><label>Location<input data-id="${a.id}" data-field="location" value="${a.location}"></label><label>Time<input data-id="${a.id}" data-field="time" value="${a.time}"></label></section>`).join('');
  editDialog.showModal();
});

document.querySelector('#editForm').addEventListener('submit', (event) => {
  event.preventDefault();
  document.querySelectorAll('#editForm input').forEach(input => {
    activities.find(a => a.id === input.dataset.id)[input.dataset.field] = input.value;
  });
  localStorage.setItem('weekend-whirl-activities', JSON.stringify(activities));
  renderCards(); editDialog.close();
});

document.querySelectorAll('.dialog-close, .dialog-button').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
renderCards(); renderRanks(); renderVotes();
