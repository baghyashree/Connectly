
import { useEffect, useMemo, useState, useRef } from 'react'
import { io } from 'socket.io-client'
import './App.css'
import Auth from './Auth'

const menu = [
  { id: 'Home', icon: '⌂' },
  { id: 'Friends', icon: '♧' },
  { id: 'Notifications', icon: '♧' },
  { id: 'Profile', icon: '◉' },
]

function Avatar({ name, color = 'purple', small = false, image }) {
  return (
    <div className={`avatar ${color} ${small ? 'small' : ''} ${image ? 'avatar-with-image' : ''}`}>
      {image ? <img src={image} alt={`${name} profile`} /> : (name || 'U').charAt(0).toUpperCase()}
    </div>
  )
}

function App() {
  const socketRef = useRef(null)

  const [token, setToken] = useState(
    localStorage.getItem('connectly_token') || ''
  )

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('connectly_user') || 'null')
    } catch {
      return null
    }
  })

  function handleAuthSuccess(data) {
    setToken(data.token)
    setCurrentUser(data.user)

    localStorage.setItem('connectly_token', data.token)
    localStorage.setItem('connectly_user', JSON.stringify(data.user))

    setProfileName(data.user.name || 'Your Name')
    setBio(data.user.bio || '')
    setProfileImage(data.user.profileImage || '')
  }

  const [activePage, setActivePage] = useState('Home')
  const [posts, setPosts] = useState([])
  const [friends, setFriends] = useState([])
  const [requests, setRequests] = useState([])
  const [sentRequests, setSentRequests] = useState([])
  const [users, setUsers] = useState([])
  const [peopleSearch, setPeopleSearch] = useState('')
  const [viewedProfile, setViewedProfile] = useState(null)
  const [viewedProfilePosts, setViewedProfilePosts] = useState([])
  const [viewedProfileLoading, setViewedProfileLoading] = useState(false)

  const [notifications, setNotifications] = useState([
    { id: 1, text: 'Welcome to your Connectly community!', read: false },
    { id: 2, text: 'Your profile is ready to personalize.', read: false },
  ])

  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')
  const [profileName, setProfileName] = useState(currentUser?.name || 'Your Name')
  const [bio, setBio] = useState(currentUser?.bio || '')
  const [editingProfile, setEditingProfile] = useState(false)
  const [profileImage, setProfileImage] = useState(currentUser?.profileImage || '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [selectedPostImage, setSelectedPostImage] = useState('')
  const [comments, setComments] = useState({})
  const [commentDrafts, setCommentDrafts] = useState({})
  const [openComments, setOpenComments] = useState({})

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }

  // Load the latest saved profile from MongoDB whenever the user logs in.
  useEffect(() => {
    async function fetchProfile() {
      try {
        const response = await fetch('http://localhost:5000/api/profile', {
          headers: authHeaders,
        })
        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.message || 'Unable to load profile')
        }

        const savedUser = {
          ...data.user,
          id: data.user._id || data.user.id,
        }

        setCurrentUser(savedUser)
        setProfileName(savedUser.name || 'Your Name')
        setBio(savedUser.bio || '')
        setProfileImage(savedUser.profileImage || '')
        localStorage.setItem('connectly_user', JSON.stringify(savedUser))
      } catch (error) {
        console.error('Profile loading error:', error)
        setNotice(error.message || 'Unable to load your profile.')
      }
    }

    if (token) fetchProfile()
  }, [token])

  function formatPost(post) {
    const author = post.author || {}
    const isOwnPost = String(author._id) === String(currentUser?.id)

    return {
      id: post._id,
      authorId: author._id || author.id || '',
      name: author.name || 'Unknown User',
      profileImage: author.profileImage || '',
      bio: author.bio || '',
      username: isOwnPost
        ? '@you'
        : `@${(author.email || 'user').split('@')[0]}`,
      avatar: (author.name || 'U').charAt(0),
      color: 'purple',
      time: new Date(post.createdAt).toLocaleString(),
      text: post.content || '',
      image: post.mediaType === 'image' ? post.mediaUrl : '',
      video: post.mediaType === 'video' ? post.mediaUrl : '',
      likes: post.likes?.length || 0,
      liked: post.likes?.some(
        (id) => String(id) === String(currentUser?.id)
      ) || false,
    }
  }

  // Real-time Socket.IO connection
  useEffect(() => {
    if (!token || !currentUser?.id) return

    const socket = io('http://localhost:5000')
    socketRef.current = socket

    socket.on('connect', () => {
      console.log('Connectly real-time connection established!')
      socket.emit('join', currentUser.id)
    })

    socket.on('newPost', (newPost) => {
      console.log('New real-time post received:', newPost)

      const formattedPost = formatPost(newPost)

      setPosts((previousPosts) => {
        const alreadyExists = previousPosts.some(
          (post) => String(post.id) === String(formattedPost.id)
        )

        if (alreadyExists) return previousPosts

        return [formattedPost, ...previousPosts]
      })
    })

    socket.on('disconnect', () => {
      console.log('Connectly disconnected')
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, [token, currentUser?.id])

  // Fetch posts from MongoDB
  useEffect(() => {
    async function fetchPosts() {
      try {
        const response = await fetch('http://localhost:5000/api/posts')
        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.message || 'Unable to fetch posts')
        }

        const savedComments = {}

        data.posts.forEach((post) => {
          savedComments[post._id] = (post.comments || []).map((comment) => ({
            id: comment._id,
            name: comment.author?.name || 'Unknown User',
            avatar: (comment.author?.name || 'U').charAt(0),
            profileImage: comment.author?.profileImage || '',
            text: comment.text,
          }))
        })

        setComments(savedComments)
        setPosts(data.posts.map(formatPost))
      } catch (error) {
        console.error('Error fetching posts:', error)
        setNotice('Unable to load posts. Please try again.')
      }
    }

    if (token) fetchPosts()
  }, [token, currentUser])

  // Load friends and requests
  async function loadFriendData() {
    try {
      const [friendsResponse, receivedResponse, sentResponse] =
        await Promise.all([
          fetch('http://localhost:5000/api/friends/friends', {
            headers: authHeaders,
          }),
          fetch('http://localhost:5000/api/friends/requests/received', {
            headers: authHeaders,
          }),
          fetch('http://localhost:5000/api/friends/requests/sent', {
            headers: authHeaders,
          }),
        ])

      const friendsData = await friendsResponse.json()
      const receivedData = await receivedResponse.json()
      const sentData = await sentResponse.json()

      if (!friendsResponse.ok) {
        throw new Error(friendsData.message || 'Unable to load friends')
      }

      if (!receivedResponse.ok) {
        throw new Error(receivedData.message || 'Unable to load requests')
      }

      if (!sentResponse.ok) {
        throw new Error(sentData.message || 'Unable to load sent requests')
      }

      setFriends(friendsData.friends || [])
      setRequests(receivedData.requests || [])
      setSentRequests(sentData.requests || [])
    } catch (error) {
      console.error('Friend loading error:', error)
      setNotice(error.message || 'Unable to load friend information.')
    }
  }

  useEffect(() => {
    if (token) loadFriendData()
  }, [token])

  // Search registered users
  async function searchPeople(event) {
    if (event) event.preventDefault()

    if (!peopleSearch.trim()) {
      setUsers([])
      return
    }

    try {
      const response = await fetch(
        `http://localhost:5000/api/friends/users?search=${encodeURIComponent(peopleSearch.trim())}`,
        { headers: authHeaders }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to search users')
      }

      setUsers(data.users || [])
    } catch (error) {
      console.error('User search error:', error)
      setNotice(error.message || 'Unable to search users.')
    }
  }

  // Open another registered user's profile
  async function openUserProfile(userId) {
    if (!userId) return

    setViewedProfileLoading(true)
    setViewedProfile(null)
    setViewedProfilePosts([])
    setActivePage('UserProfile')
    setNotice('')

    try {
      const response = await fetch(
        `http://localhost:5000/api/friends/users/${userId}/profile`,
        { headers: authHeaders }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to load this profile')
      }

      setViewedProfile(data.user)
      setViewedProfilePosts((data.posts || []).map(formatPost))
    } catch (error) {
      console.error('Other user profile error:', error)
      setNotice(error.message || 'Unable to load this profile.')
      setActivePage('Friends')
    } finally {
      setViewedProfileLoading(false)
    }
  }

  // Send friend request
  async function sendFriendRequest(userId) {
    try {
      const response = await fetch(
        `http://localhost:5000/api/friends/requests/${userId}`,
        {
          method: 'POST',
          headers: authHeaders,
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to send friend request')
      }

      setNotice('Friend request sent successfully! 💜')
      await loadFriendData()
      await searchPeople()
    } catch (error) {
      console.error('Send request error:', error)
      setNotice(error.message || 'Unable to send friend request.')
    }
  }

  // Accept or reject a received request
  async function handleRequest(requestId, action) {
    try {
      const response = await fetch(
        `http://localhost:5000/api/friends/requests/${requestId}/respond`,
        {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ action }),
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to respond to request')
      }

      setNotice(
        action === 'accept'
          ? 'Friend request accepted! You are now connected. 💜'
          : 'Friend request declined.'
      )

      await loadFriendData()
      await searchPeople()
    } catch (error) {
      console.error('Request response error:', error)
      setNotice(error.message || 'Unable to update friend request.')
    }
  }

  // NEW: Remove an existing friend
  async function removeFriend(friendId) {
    const confirmed = window.confirm(
      'Are you sure you want to remove this friend?'
    )

    if (!confirmed) return

    try {
      const response = await fetch(
        `http://localhost:5000/api/friends/${friendId}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to remove friend')
      }

      setNotice('Friend removed successfully!')

      await loadFriendData()
      await searchPeople()
    } catch (error) {
      console.error('Remove friend error:', error)
      setNotice(error.message || 'Unable to remove friend.')
    }
  }

  // Profile picture upload
  function readImage(file, callback) {
    if (!file) return

    if (!file.type.startsWith('image/')) {
      setNotice('Please choose an image file.')
      return
    }

    if (file.size > 5 * 1024 * 1024) {
      setNotice('Please choose an image smaller than 5 MB.')
      return
    }

    const reader = new FileReader()
    reader.onload = () => callback(String(reader.result))
    reader.onerror = () => setNotice('Could not read that image.')
    reader.readAsDataURL(file)
  }

  // Save profile details to MongoDB.
  async function saveProfile(event) {
    event.preventDefault()

    const trimmedName = profileName.trim()
    const trimmedBio = bio.trim()

    if (!trimmedName) {
      setNotice('Please enter your display name.')
      return
    }

    if (trimmedBio.length > 160) {
      setNotice('Your bio must be 160 characters or fewer.')
      return
    }

    setProfileSaving(true)

    try {
      const response = await fetch('http://localhost:5000/api/profile', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          name: trimmedName,
          bio: trimmedBio,
          profileImage,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to update profile')
      }

      const savedUser = {
        ...data.user,
        id: data.user._id || data.user.id,
      }

      setCurrentUser(savedUser)
      setProfileName(savedUser.name || 'Your Name')
      setBio(savedUser.bio || '')
      setProfileImage(savedUser.profileImage || '')
      localStorage.setItem('connectly_user', JSON.stringify(savedUser))

      setEditingProfile(false)
      setNotice('Your profile has been saved successfully! 💜')
    } catch (error) {
      console.error('Profile update error:', error)
      setNotice(error.message || 'Unable to save your profile.')
    } finally {
      setProfileSaving(false)
    }
  }

  // Post image and video upload
  function readPostMedia(file) {
    if (!file) return

    const isImage = file.type.startsWith('image/')
    const isVideo = file.type.startsWith('video/')

    if (!isImage && !isVideo) {
      setNotice('Please choose an image or video file.')
      return
    }

    const maxSize = isImage ? 5 * 1024 * 1024 : 12 * 1024 * 1024

    if (file.size > maxSize) {
      setNotice(
        isImage
          ? 'Please choose an image smaller than 5 MB.'
          : 'Please choose a video smaller than 12 MB.'
      )
      return
    }

    const reader = new FileReader()

    reader.onload = () => {
      setSelectedPostImage({
        url: String(reader.result),
        type: isImage ? 'image' : 'video',
      })
      setNotice('')
    }

    reader.onerror = () => setNotice('Could not read that media file.')
    reader.readAsDataURL(file)
  }

  const filteredPosts = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return posts

    return posts.filter((post) =>
      `${post.name} ${post.username} ${post.text}`
        .toLowerCase()
        .includes(query)
    )
  }, [posts, search])

  // Publish post
  async function publishPost(event) {
    event.preventDefault()

    if (!draft.trim() && !selectedPostImage) {
      setNotice('Write something or add an image or video before publishing.')
      return
    }

    try {
      const response = await fetch('http://localhost:5000/api/posts', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          content: draft.trim(),
          mediaUrl: selectedPostImage?.url || '',
          mediaType: selectedPostImage?.type || '',
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to publish post')
      }

      setPosts((current) => {
        const newPost = formatPost(data.post)

        const alreadyExists = current.some(
          (post) => String(post.id) === String(newPost.id)
        )

        if (alreadyExists) return current

        return [newPost, ...current]
      })

      setDraft('')
      setSelectedPostImage('')
      setSearch('')
      setActivePage('Home')
      setNotice('Your post has been published! ✨')
    } catch (error) {
      console.error('Post publishing error:', error)
      setNotice(error.message || 'Unable to publish your post.')
    }
  }

  async function copyPost(post) {
    const textToCopy = `${post.name} (${post.username})\n${post.text}`

    try {
      await navigator.clipboard.writeText(textToCopy)
      setNotice('Post copied to your clipboard!')
    } catch {
      setNotice('Copy was blocked by your browser.')
    }
  }

  async function sharePost(post) {
    try {
      if (navigator.share) {
        await navigator.share({
          title: `Connectly post by ${post.name}`,
          text: post.text,
          url: window.location.href,
        })
        setNotice('Thanks for sharing!')
      } else {
        await copyPost(post)
      }
    } catch (error) {
      if (error?.name !== 'AbortError') await copyPost(post)
    }
  }

  function toggleComments(postId) {
    setOpenComments((current) => ({
      ...current,
      [postId]: !current[postId],
    }))
  }

  // Add comment
  async function addComment(event, postId) {
    event.preventDefault()

    const text = (commentDrafts[postId] || '').trim()
    if (!text) return

    try {
      const response = await fetch(
        `http://localhost:5000/api/posts/${postId}/comments`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ text }),
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to add comment')
      }

      const savedComment =
        data.post.comments[data.post.comments.length - 1]

      const comment = {
        id: savedComment._id,
        name: savedComment.author?.name || profileName,
        avatar: (savedComment.author?.name || profileName).charAt(0),
        profileImage: savedComment.author?.profileImage || '',
        text: savedComment.text,
      }

      setComments((current) => ({
        ...current,
        [postId]: [...(current[postId] || []), comment],
      }))

      setCommentDrafts((current) => ({
        ...current,
        [postId]: '',
      }))

      setOpenComments((current) => ({
        ...current,
        [postId]: true,
      }))

      setNotice('Comment added successfully! 💬')
    } catch (error) {
      console.error('Comment error:', error)
      setNotice(error.message || 'Unable to add comment.')
    }
  }

  // Like or unlike post
  async function toggleLike(id) {
    try {
      const response = await fetch(
        `http://localhost:5000/api/posts/${id}/like`,
        {
          method: 'PUT',
          headers: authHeaders,
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Unable to update like')
      }

      const updatedPost = formatPost(data.post)

      setPosts((current) =>
        current.map((post) =>
          String(post.id) === String(id)
            ? {
                ...post,
                likes: updatedPost.likes,
                liked: updatedPost.liked,
              }
            : post
        )
      )
    } catch (error) {
      console.error('Like error:', error)
      setNotice(error.message || 'Unable to update like.')
    }
  }

  function navigate(page) {
    setActivePage(page)
    setNotice('')

    if (page === 'Friends' && token) {
      loadFriendData()
    }

    if (page === 'Notifications') {
      setNotifications((current) =>
        current.map((item) => ({ ...item, read: true }))
      )
    }
  }

  function logout() {
    localStorage.removeItem('connectly_token')
    localStorage.removeItem('connectly_user')

    setToken('')
    setCurrentUser(null)
    setProfileName('Your Name')
    setBio('')
    setProfileImage('')
    setEditingProfile(false)
    setPosts([])
    setFriends([])
    setRequests([])
    setSentRequests([])
    setUsers([])
    setViewedProfile(null)
    setViewedProfilePosts([])
    setActivePage('Home')
    setNotice('')
  }

  const unreadCount = notifications.filter((item) => !item.read).length

  if (!token) {
    return <Auth onAuthSuccess={handleAuthSuccess} />
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => navigate('Home')}>
          connectly<span>.</span>
        </button>

        <label className="search-box">
          <span>⌕</span>
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setActivePage('Home')
            }}
            placeholder="Search posts or people..."
          />

          {search && (
            <button
              type="button"
              className="clear-search"
              onClick={() => setSearch('')}
            >
              ×
            </button>
          )}
        </label>

        <button className="top-profile" onClick={() => navigate('Profile')}>
          <Avatar name={profileName} image={profileImage} />
          <span>{profileName}</span>
        </button>

        <button className="secondary-button" onClick={logout}>
          Logout
        </button>
      </header>

      <div className="page-layout">
        <aside className="left-panel">
          <div className="mini-profile">
            <div className="profile-cover" />
            <Avatar name={profileName} image={profileImage} />
            <h3>{profileName}</h3>
            <p>@you</p>

            <div className="profile-stats">
              <div>
                <strong>{posts.length}</strong>
                <span>Posts</span>
              </div>
              <div>
                <strong>{friends.length}</strong>
                <span>Friends</span>
              </div>
            </div>
          </div>

          <nav className="side-menu">
            {menu.map((item) => (
              <button
                key={item.id}
                className={`menu-item ${activePage === item.id ? 'selected' : ''}`}
                onClick={() => navigate(item.id)}
              >
                <span className="menu-icon">{item.icon}</span>
                <span>{item.id}</span>

                {item.id === 'Friends' && requests.length > 0 && (
                  <span className="menu-count">{requests.length}</span>
                )}

                {item.id === 'Notifications' && unreadCount > 0 && (
                  <span className="menu-count">{unreadCount}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="sidebar-note">
            <span>✦</span>
            <strong>Your space. Your people.</strong>
            <p>Share the little things that make your day special.</p>
          </div>
        </aside>

        <main className="main-content">
          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button onClick={() => setNotice('')}>×</button>
            </div>
          )}

          {activePage === 'Home' && (
            <>
              <section className="hero-card">
                <div className="hero-copy">
                  <span className="eyebrow">YOUR COMMUNITY, YOUR WAY</span>
                  <h1>
                    A little closer,<br />every day. <span>✦</span>
                  </h1>
                  <p>Your people, your stories, your moments.</p>
                </div>

                <div className="hero-decoration" aria-hidden="true">
                  <span>✳</span>
                  <span>♡</span>
                  <span>✦</span>
                </div>
              </section>

              <form className="composer card" onSubmit={publishPost}>
                <div className="composer-heading">
                  <Avatar name={profileName} image={profileImage} />
                  <div>
                    <strong>Share a moment</strong>
                    <p>What's happening in your world?</p>
                  </div>
                </div>

                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Write something worth sharing..."
                  rows={3}
                  maxLength={2000}
                />

                {selectedPostImage && (
                  <div className="image-preview-wrap">
                    {selectedPostImage.type === 'video' ? (
                      <video
                        className="post-image-preview"
                        src={selectedPostImage.url}
                        controls
                        preload="metadata"
                      />
                    ) : (
                      <img
                        className="post-image-preview"
                        src={selectedPostImage.url}
                        alt="Selected post preview"
                      />
                    )}

                    <button
                      type="button"
                      className="remove-image-button"
                      onClick={() => setSelectedPostImage('')}
                    >
                      Remove attachment ×
                    </button>
                  </div>
                )}

                <div className="composer-bottom">
                  <label className="upload-image-button">
                    <span>▧ Add photo / video</span>
                    <input
                      type="file"
                      accept="image/*,video/*"
                      onChange={(event) => {
                        readPostMedia(event.target.files?.[0])
                        event.target.value = ''
                      }}
                    />
                  </label>

                  <span>{draft.length}/2000 characters</span>

                  <button className="primary-button" type="submit">
                    Publish post ↗
                  </button>
                </div>
              </form>

              <div className="feed-heading">
                <div>
                  <h2>Your feed</h2>
                  <p>Fresh moments from your community</p>
                </div>
                <span className="live-label"><i /> LATEST</span>
              </div>

              {filteredPosts.length === 0 ? (
                <div className="empty-state card">
                  <span>⌕</span>
                  <h3>No posts found</h3>
                  <p>Try another search or write a new post.</p>
                  <button
                    className="secondary-button"
                    onClick={() => setSearch('')}
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                filteredPosts.map((post) => (
                  <article className="post-card card" key={post.id}>
                    <div className="post-heading">
                      <button
                        type="button"
                        onClick={() => post.authorId && openUserProfile(post.authorId)}
                        title={`View ${post.name}'s profile`}
                        style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                      >
                        <Avatar name={post.name} color={post.color} image={post.profileImage} />
                      </button>
                      <div className="author-info">
                        <button
                          type="button"
                          onClick={() => post.authorId && openUserProfile(post.authorId)}
                          title={`View ${post.name}'s profile`}
                          style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: 'inherit' }}
                        >
                          {post.name}
                        </button>
                        <p>{post.username} · {post.time}</p>
                      </div>
                    </div>

                    <p className="post-body">{post.text}</p>

                    {post.image && (
                      <img className="post-image" src={post.image} alt="Post attachment" />
                    )}

                    {post.video && (
                      <video className="post-image" src={post.video} controls preload="metadata">
                        Your browser does not support video playback.
                      </video>
                    )}

                    <div className="post-metrics">
                      <span>{post.liked ? '💜' : '♡'} {post.likes} likes</span>
                      <span>Community post</span>
                    </div>

                    <div className="post-buttons">
                      <button
                        className={post.liked ? 'liked' : ''}
                        onClick={() => toggleLike(post.id)}
                      >
                        {post.liked ? '♥ Liked' : '♡ Like'}
                      </button>

                      <button onClick={() => toggleComments(post.id)}>
                        ◯ Comment ({(comments[post.id] || []).length})
                      </button>

                      <button onClick={() => copyPost(post)}>▢ Copy post</button>
                      <button onClick={() => sharePost(post)}>↗ Share</button>
                    </div>

                    {openComments[post.id] && (
                      <div className="comments-panel">
                        <div className="comments-list">
                          {(comments[post.id] || []).length === 0 ? (
                            <p className="no-comments">
                              No comments yet. Start the conversation!
                            </p>
                          ) : (
                            (comments[post.id] || []).map((comment) => (
                              <div className="comment-item" key={comment.id}>
                                <Avatar name={comment.name} image={comment.profileImage} small />
                                <div className="comment-content">
                                  <strong>{comment.name}</strong>
                                  <p>{comment.text}</p>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <form
                          className="comment-form"
                          onSubmit={(event) => addComment(event, post.id)}
                        >
                          <input
                            value={commentDrafts[post.id] || ''}
                            onChange={(event) =>
                              setCommentDrafts((current) => ({
                                ...current,
                                [post.id]: event.target.value,
                              }))
                            }
                            placeholder="Write a comment..."
                            maxLength={500}
                          />

                          <button className="primary-button" type="submit">
                            Send
                          </button>
                        </form>
                      </div>
                    )}
                  </article>
                ))
              )}
            </>
          )}

          {activePage === 'Friends' && (
            <section className="page-section">
              <div className="section-heading">
                <span className="eyebrow">YOUR COMMUNITY</span>
                <h1>Friends <span>♡</span></h1>
                <p>Find people and build your Connectly community.</p>
              </div>

              {/* Find registered users */}
              <div className="card section-card">
                <h2>Find people</h2>

                <form className="comment-form" onSubmit={searchPeople}>
                  <input
                    value={peopleSearch}
                    onChange={(event) => setPeopleSearch(event.target.value)}
                    placeholder="Search by name or email..."
                  />

                  <button className="primary-button" type="submit">
                    Search
                  </button>
                </form>

                {users.length === 0 ? (
                  <p className="muted">
                    Search for another registered Connectly user.
                  </p>
                ) : (
                  users.map((user) => {
                    const alreadyFriend = friends.some(
                      (friend) => String(friend._id) === String(user._id)
                    )

                    const requestSent = sentRequests.some(
                      (request) =>
                        String(request.receiver?._id) === String(user._id)
                    )

                    return (
                      <div className="friend-row" key={user._id}>
                        <button
                          type="button"
                          onClick={() => openUserProfile(user._id)}
                          style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                        >
                          <Avatar name={user.name} image={user.profileImage} />
                        </button>

                        <div className="friend-details">
                          <strong>
                            <button
                              type="button"
                              onClick={() => openUserProfile(user._id)}
                              style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: 'inherit' }}
                            >
                              {user.name}
                            </button>
                          </strong>
                          <p>{user.bio || user.email}</p>
                        </div>

                        {alreadyFriend ? (
                          <span className="connected-label">● Connected</span>
                        ) : requestSent ? (
                          <span className="connected-label">Request sent</span>
                        ) : (
                          <button
                            className="primary-button"
                            onClick={() => sendFriendRequest(user._id)}
                          >
                            Add friend
                          </button>
                        )}
                      </div>
                    )
                  })
                )}
              </div>

              {/* Received requests */}
              <div className="card section-card">
                <h2>
                  Friend requests{' '}
                  <span className="count-pill">{requests.length}</span>
                </h2>

                {requests.length === 0 ? (
                  <p className="muted">
                    You're all caught up! No pending requests.
                  </p>
                ) : (
                  requests.map((request) => (
                    <div className="friend-row" key={request._id}>
                      <button
                        type="button"
                        onClick={() => request.sender?._id && openUserProfile(request.sender._id)}
                        style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                      >
                        <Avatar
                          name={request.sender?.name || 'User'}
                          image={request.sender?.profileImage}
                        />
                      </button>

                      <div className="friend-details">
                        <strong>
                          <button
                            type="button"
                            onClick={() => request.sender?._id && openUserProfile(request.sender._id)}
                            style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: 'inherit' }}
                          >
                            {request.sender?.name || 'Unknown User'}
                          </button>
                        </strong>
                        <p>{request.sender?.bio || 'Wants to connect with you'}</p>
                      </div>

                      <button
                        className="primary-button"
                        onClick={() => handleRequest(request._id, 'accept')}
                      >
                        Accept
                      </button>

                      <button
                        className="secondary-button"
                        onClick={() => handleRequest(request._id, 'reject')}
                      >
                        Decline
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Sent requests */}
              <div className="card section-card">
                <h2>Sent requests</h2>

                {sentRequests.length === 0 ? (
                  <p className="muted">
                    You haven't sent any pending requests.
                  </p>
                ) : (
                  sentRequests.map((request) => (
                    <div className="friend-row" key={request._id}>
                      <button
                        type="button"
                        onClick={() => request.receiver?._id && openUserProfile(request.receiver._id)}
                        style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                      >
                        <Avatar
                          name={request.receiver?.name || 'User'}
                          image={request.receiver?.profileImage}
                        />
                      </button>

                      <div className="friend-details">
                        <strong>
                          <button
                            type="button"
                            onClick={() => request.receiver?._id && openUserProfile(request.receiver._id)}
                            style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: 'inherit' }}
                          >
                            {request.receiver?.name || 'Unknown User'}
                          </button>
                        </strong>
                        <p>{request.receiver?.bio || request.receiver?.email}</p>
                      </div>

                      <span className="connected-label">Request sent</span>
                    </div>
                  ))
                )}
              </div>

              {/* Actual friends with Remove Friend feature */}
              <div className="card section-card">
                <h2>Your friends ({friends.length})</h2>

                {friends.length === 0 ? (
                  <p className="muted">
                    You haven't connected with anyone yet.
                  </p>
                ) : (
                  friends.map((friend) => (
                    <div className="friend-row" key={friend._id}>
                      <button
                        type="button"
                        onClick={() => openUserProfile(friend._id)}
                        style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                      >
                        <Avatar name={friend.name || 'User'} image={friend.profileImage} />
                      </button>

                      <div className="friend-details">
                        <strong>
                          <button
                            type="button"
                            onClick={() => openUserProfile(friend._id)}
                            style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: 'inherit' }}
                          >
                            {friend.name}
                          </button>
                        </strong>
                        <p>{friend.bio || friend.email}</p>
                      </div>

                      <div className="friend-actions">
                        <span className="connected-label">● Connected</span>

                        <button
                          className="secondary-button"
                          onClick={() => removeFriend(friend._id)}
                        >
                          Remove friend
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {activePage === 'UserProfile' && (
            <section className="page-section">
              <button
                className="secondary-button"
                onClick={() => {
                  setActivePage('Friends')
                  setViewedProfile(null)
                }}
              >
                ← Back to Friends
              </button>

              {viewedProfileLoading ? (
                <div className="card empty-state">
                  <h3>Loading profile...</h3>
                  <p>Please wait while we fetch this user's details.</p>
                </div>
              ) : viewedProfile ? (
                <>
                  <div className="section-heading">
                    <span className="eyebrow">CONNECTLY COMMUNITY</span>
                    <h1>{viewedProfile.name}'s profile</h1>
                    <p>Get to know this member of your community.</p>
                  </div>

                  <div className="card profile-page-card">
                    <div className="large-profile-cover" />
                    <Avatar
                      name={viewedProfile.name}
                      image={viewedProfile.profileImage}
                    />
                    <h2>{viewedProfile.name}</h2>
                    <p className="profile-username">
                      {viewedProfile.email ? `@${viewedProfile.email.split('@')[0]}` : '@connectly-user'}
                    </p>
                    <p className="profile-bio">
                      {viewedProfile.bio || 'This user has not added a bio yet.'}
                    </p>

                    <div className="profile-page-stats">
                      <span>
                        <strong>{viewedProfilePosts.length}</strong> posts
                      </span>
                      <span>
                        <strong>{viewedProfile.friends?.length || 0}</strong> friends
                      </span>
                    </div>

                    {friends.some((friend) => String(friend._id) === String(viewedProfile._id)) ? (
                      <span className="connected-label">● Connected</span>
                    ) : sentRequests.some((request) => String(request.receiver?._id) === String(viewedProfile._id)) ? (
                      <span className="connected-label">Request sent</span>
                    ) : requests.some((request) => String(request.sender?._id) === String(viewedProfile._id)) ? (
                      <button
                        className="primary-button"
                        onClick={() => {
                          const request = requests.find(
                            (item) => String(item.sender?._id) === String(viewedProfile._id)
                          )
                          if (request) handleRequest(request._id, 'accept')
                        }}
                      >
                        Accept friend request
                      </button>
                    ) : (
                      <button
                        className="primary-button"
                        onClick={() => sendFriendRequest(viewedProfile._id)}
                      >
                        Add friend
                      </button>
                    )}
                  </div>

                  <div className="card section-card">
                    <h2>Friends ({viewedProfile.friends?.length || 0})</h2>
                    {!viewedProfile.friends?.length ? (
                      <p className="muted">No friends to show yet.</p>
                    ) : (
                      viewedProfile.friends.map((friend) => (
                        <div className="friend-row" key={friend._id}>
                          <button
                            type="button"
                            onClick={() => openUserProfile(friend._id)}
                            style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                          >
                            <Avatar name={friend.name || 'User'} image={friend.profileImage} />
                          </button>
                          <div className="friend-details">
                            <strong>
                              <button
                                type="button"
                                onClick={() => openUserProfile(friend._id)}
                                style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 700, color: 'inherit' }}
                              >
                                {friend.name}
                              </button>
                            </strong>
                            <p>{friend.bio || friend.email}</p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <h2 className="profile-post-heading">Posts by {viewedProfile.name}</h2>
                  {viewedProfilePosts.length === 0 ? (
                    <div className="card empty-state">
                      <p>This user hasn't published any posts yet.</p>
                    </div>
                  ) : (
                    viewedProfilePosts.map((post) => (
                      <article className="card post-card" key={post.id}>
                        <div className="post-heading">
                          <Avatar name={post.name} image={post.profileImage} />
                          <div className="author-info">
                            <strong>{post.name}</strong>
                            <p>{post.time}</p>
                          </div>
                        </div>
                        {post.text && <p className="post-body">{post.text}</p>}
                        {post.image && (
                          <img className="post-image" src={post.image} alt="Post attachment" />
                        )}
                        {post.video && (
                          <video className="post-image" src={post.video} controls preload="metadata">
                            Your browser does not support video playback.
                          </video>
                        )}
                      </article>
                    ))
                  )}
                </>
              ) : (
                <div className="card empty-state">
                  <h3>Profile unavailable</h3>
                  <p>We couldn't load this user's profile. Please try again.</p>
                </div>
              )}
            </section>
          )}

          {activePage === 'Notifications' && (
            <section className="page-section">
              <div className="section-heading">
                <span className="eyebrow">STAY IN THE LOOP</span>
                <h1>Notifications <span>✦</span></h1>
                <p>Little updates from your Connectly world.</p>
              </div>

              <div className="card section-card">
                {notifications.length === 0 ? (
                  <p className="muted">No notifications yet.</p>
                ) : (
                  notifications.map((item) => (
                    <div className="notification-row" key={item.id}>
                      <span className="notification-icon">✦</span>
                      <p>{item.text}</p>
                      {!item.read && <span className="unread-dot" />}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {activePage === 'Profile' && (
            <section className="page-section">
              <div className="section-heading">
                <span className="eyebrow">YOUR CORNER OF CONNECTLY</span>
                <h1>My profile <span>♡</span></h1>
                <p>Make this little space yours.</p>
              </div>

              <div className="card profile-page-card">
                <div className="large-profile-cover" />

                <Avatar name={profileName} image={profileImage} />

                {editingProfile ? (
                  <form
                    className="profile-edit-form"
                    onSubmit={saveProfile}
                  >
                    <label className="profile-photo-picker">
                      Profile picture
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(event) => {
                          readImage(event.target.files?.[0], setProfileImage)
                          event.target.value = ''
                        }}
                      />
                    </label>

                    <label>
                      Display name
                      <input
                        value={profileName}
                        onChange={(event) => setProfileName(event.target.value)}
                        required
                        maxLength={50}
                      />
                    </label>

                    <label>
                      Bio
                      <textarea
                        value={bio}
                        onChange={(event) => setBio(event.target.value)}
                        maxLength={160}
                        placeholder="A little about you..."
                      />
                    </label>

                    <button
                      className="primary-button"
                      type="submit"
                      disabled={profileSaving}
                    >
                      {profileSaving ? 'Saving...' : 'Save changes'}
                    </button>

                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => {
                        setProfileName(currentUser?.name || 'Your Name')
                        setBio(currentUser?.bio || '')
                        setProfileImage(currentUser?.profileImage || '')
                        setEditingProfile(false)
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <h2>{profileName}</h2>
                    <p className="profile-username">@you</p>
                    <p className="profile-bio">{bio}</p>

                    <div className="profile-page-stats">
                      <span>
                        <strong>
                          {posts.filter((post) => post.username === '@you').length}
                        </strong> posts
                      </span>

                      <span>
                        <strong>{friends.length}</strong> friends
                      </span>
                    </div>

                    <button
                      className="primary-button"
                      onClick={() => setEditingProfile(true)}
                    >
                      Edit profile
                    </button>
                  </>
                )}
              </div>

              <h2 className="profile-post-heading">My posts</h2>

              {posts.filter((post) => post.username === '@you').length === 0 ? (
                <div className="card empty-state">
                  <p>You haven't published a post yet.</p>

                  <button
                    className="secondary-button"
                    onClick={() => navigate('Home')}
                  >
                    Create your first post
                  </button>
                </div>
              ) : (
                posts
                  .filter((post) => post.username === '@you')
                  .map((post) => (
                    <article className="card post-card" key={post.id}>
                      <p className="post-body">{post.text}</p>

                      {post.image && (
                        <img className="post-image" src={post.image} alt="Post attachment" />
                      )}

                      {post.video && (
                        <video className="post-image" src={post.video} controls preload="metadata">
                          Your browser does not support video playback.
                        </video>
                      )}
                    </article>
                  ))
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
