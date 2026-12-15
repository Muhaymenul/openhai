FROM public.ecr.aws/docker/library/nginx@sha256:15f5fb02d6a2d69445635ec1c4caeb155bd536375b1fd23e7fd81cb472df081b
# Apply updates from the image's own stable Alpine branch.
RUN apk --no-cache upgrade
USER 101:101
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
