# portfolio-2027 — static site served by nginx
FROM nginx:1.27-alpine

# Site files (public/ holds the résumé PDF; create it if it is missing so the build never fails)
COPY index.html styles.css script.js /usr/share/nginx/html/
COPY fonts/ /usr/share/nginx/html/fonts/
RUN mkdir -p /usr/share/nginx/html/public
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
