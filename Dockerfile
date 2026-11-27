# portfolio-2027 — static site served by nginx
FROM nginx:1.27-alpine

# Site files
COPY index.html styles.css script.js /usr/share/nginx/html/
COPY public/ /usr/share/nginx/html/public/
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
